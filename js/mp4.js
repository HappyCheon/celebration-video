/* 브라우저 녹화기(MediaRecorder)가 만든 조각(fMP4) 영상을 보통 MP4로 다시 엮는다.
   크롬은 조각 MP4 안에 오디오 설명(esds)을 덜 갖춰 쓰기 때문에, 윈도우 기본 미디어 플레이어 같은
   재생기가 영상만 트는 일이 있다. 여기서는 샘플을 그대로 옮겨(다시 압축하지 않음) 표준 MP4
   (ftyp → moov → mdat, moov 먼저)로 새로 쓴다. AAC는 ffmpeg처럼 esds에 SL 설정까지 넣는다. */
(function () {
  'use strict';
  const u16 = n => [(n >>> 8) & 255, n & 255];
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const i32 = n => u32(n >>> 0);
  const str = s => Array.from(s, c => c.charCodeAt(0));
  const B = (...parts) => {
    const list = [];
    const push = p => {
      if (typeof p === 'number') list.push(p);
      else if (p instanceof Uint8Array) list.push(p);
      else if (Array.isArray(p)) for (const q of p) push(q);
      else if (ArrayBuffer.isView(p)) list.push(new Uint8Array(p.buffer, p.byteOffset, p.byteLength));
      else if (p instanceof ArrayBuffer) list.push(new Uint8Array(p));
    };
    for (const p of parts) push(p);
    let n = 0; for (const a of list) n += typeof a === 'number' ? 1 : a.length;
    const out = new Uint8Array(n); let at = 0;
    for (const a of list) { if (typeof a === 'number') out[at++] = a & 255; else { out.set(a, at); at += a.length; } }
    return out;
  };
  const box = (type, ...parts) => { const body = B(...parts); return B(u32(body.length + 8), str(type), body); };
  const full = (type, v, flags, ...parts) => box(type, u32(((v & 255) << 24) | (flags & 0xffffff)), ...parts);

  function parse(u8, start, end) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
    let o = start;
    while (o + 8 <= end) {
      let size = dv.getUint32(o), type = String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]), hdr = 8;
      if (size === 1) { size = dv.getUint32(o + 8) * 4294967296 + dv.getUint32(o + 12); hdr = 16; }
      else if (size === 0) size = end - o;
      if (size < 8 || o + size > end) break;
      out.push({ type, start: o, data: o + hdr, size, end: o + size });
      o += size;
    }
    return out;
  }
  const kids = (u8, b) => parse(u8, b.data, b.end);
  const one = (list, type) => list.find(x => x.type === type) || null;

  function readSize(u8, p) {     // 1~4바이트 확장 길이
    let n = 0;
    for (let i = 0; i < 4; i++) { const b = u8[p++]; n = (n << 7) | (b & 127); if (!(b & 128)) break; }
    return [n, p];
  }
  function descSize(n) {         // 4바이트 확장 길이
    return [(n >>> 21) & 127 | 128, (n >>> 14) & 127 | 128, (n >>> 7) & 127 | 128, n & 127];
  }

  /* 크롬의 esds에서 AudioSpecificConfig를 꺼내, 표준 esds(ES → DecoderConfig → DecoderSpecificInfo → SLConfig)로 다시 쓴다 */
  function rebuildEsds(u8, b) {
    let p = b.data + 4;                               // fullbox version/flags 4바이트는 건너뛴다
    if (u8[p] !== 3) return null;
    let n; [n, p] = readSize(u8, p + 1);
    const esId = [u8[p], u8[p + 1]], flags = u8[p + 2]; p += 3;
    if (flags & 0x80) p += 2;
    if (flags & 0x40) p += 1 + u8[p];
    if (flags & 0x20) p += 2;
    if (u8[p] !== 4) return null;
    [n, p] = readSize(u8, p + 1);
    const oti = u8[p], st = u8[p + 1], buf = [u8[p + 2], u8[p + 3], u8[p + 4]];
    const maxB = Array.from(u8.subarray(p + 5, p + 9)), avgB = Array.from(u8.subarray(p + 9, p + 13));
    p += 13;
    if (u8[p] !== 5) return null;
    let len; [len, p] = readSize(u8, p + 1);
    const asc = Array.from(u8.subarray(p, p + len));
    const dsi = [5, ...descSize(asc.length), ...asc];
    const dcBody = [oti || 0x40, st || 0x15, ...buf, ...maxB, ...avgB, ...dsi];
    const dc = [4, ...descSize(dcBody.length), ...dcBody];
    const sl = [6, ...descSize(1), 2];                 // SLConfigDescriptor, predefined = 2
    const esBody = [...esId, flags, ...dc, ...sl];
    return box('esds', [0, 0, 0, 0], [3, ...descSize(esBody.length), ...esBody]);
  }

  /* mp4a 항목: 채널·표본율은 그대로 두고 자식 상자(esds)만 새로 쓴다 */
  function fixAudioEntry(raw) {
    if (String.fromCharCode(raw[4], raw[5], raw[6], raw[7]) !== 'mp4a') return raw;
    const keep = [], sub = parse(raw, 36, raw.length);
    for (const c of sub) {
      if (c.type === 'esds') {
        const e = rebuildEsds(raw, c);
        if (e) keep.push(e); else keep.push(raw.subarray(c.start, c.end));
      } else keep.push(raw.subarray(c.start, c.end));
    }
    return B(raw.subarray(0, 36), ...keep);
  }

  function rle(values) {            // 같은 값끼리 묶어 [개수, 값] 목록으로
    const out = [];
    for (const v of values) {
      const l = out[out.length - 1];
      if (l && l[1] === v) l[0]++; else out.push([1, v]);
    }
    return out;
  }

  function convert(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const top = parse(u8, 0, u8.length);
    const moov = one(top, 'moov');
    if (!moov || !one(top, 'moof')) return null;
    const mc = kids(u8, moov);

    /* 트랙 정보 */
    const tracks = {};
    const order = [];
    for (const trak of mc.filter(b => b.type === 'trak')) {
      const tc = kids(u8, trak), tkhd = one(tc, 'tkhd'), mdia = one(tc, 'mdia'), mdhd = one(kids(u8, mdia), 'mdhd'), hdlr = one(kids(u8, mdia), 'hdlr');
      const v = u8[tkhd.data];
      const id = dv.getUint32(tkhd.data + (v === 1 ? 20 : 12));
      const kind = String.fromCharCode(u8[hdlr.data + 8], u8[hdlr.data + 9], u8[hdlr.data + 10], u8[hdlr.data + 11]);
      const mv = u8[mdhd.data];
      const timescale = dv.getUint32(mdhd.data + (mv === 1 ? 20 : 12));
      const mn = kids(u8, one(kids(u8, mdia), 'minf')), stbl = one(mn, 'stbl'), stsd = one(kids(u8, stbl), 'stsd');
      const es = dv.getUint32(stsd.data + 4), entryStart = stsd.data + 8, entrySize = dv.getUint32(entryStart);
      let entry = u8.slice(entryStart, entryStart + entrySize);
      if (kind === 'soun') entry = fixAudioEntry(entry);
      const width = dv.getUint32(tkhd.end - 8) / 65536, height = dv.getUint32(tkhd.end - 4) / 65536;
      tracks[id] = { id, kind, timescale, entry, width, height, samples: [], nextDts: 0 };
      order.push(tracks[id]);
    }
    /* 조각 기본값(trex) */
    const mvex = one(mc, 'mvex');
    if (mvex) for (const t of kids(u8, mvex).filter(b => b.type === 'trex')) {
      const id = dv.getUint32(t.data + 4), tr = tracks[id];
      if (tr) tr.trex = { dur: dv.getUint32(t.data + 12), size: dv.getUint32(t.data + 16), flags: dv.getUint32(t.data + 20) };
    }

    /* 조각(moof)에서 샘플 꺼내기 */
    for (const moof of top.filter(b => b.type === 'moof')) {
      for (const traf of kids(u8, moof).filter(b => b.type === 'traf')) {
        const cs = kids(u8, traf);
        const tfhd = one(cs, 'tfhd');
        const hf = dv.getUint32(tfhd.data) & 0xffffff;
        const tr = tracks[dv.getUint32(tfhd.data + 4)];
        if (!tr) continue;
        let p = tfhd.data + 8;
        if (hf & 0x1) { p += 8; }
        if (hf & 0x2) { p += 4; }
        const defDur = (hf & 0x8) ? dv.getUint32(p) : (tr.trex ? tr.trex.dur : 0); if (hf & 0x8) p += 4;
        const defSize = (hf & 0x10) ? dv.getUint32(p) : (tr.trex ? tr.trex.size : 0); if (hf & 0x10) p += 4;
        const defFlags = (hf & 0x20) ? dv.getUint32(p) : (tr.trex ? tr.trex.flags : 0);
        const tfdt = one(cs, 'tfdt');
        let dts = tfdt ? (u8[tfdt.data] === 1 ? dv.getUint32(tfdt.data + 4) * 4294967296 + dv.getUint32(tfdt.data + 8) : dv.getUint32(tfdt.data + 4)) : tr.nextDts;
        let pos = null;
        for (const trun of cs.filter(b => b.type === 'trun')) {
          const ver = u8[trun.data], fl = (dv.getUint32(trun.data) & 0xffffff), count = dv.getUint32(trun.data + 4);
          let q = trun.data + 8;
          if (fl & 0x1) { pos = moof.start + dv.getInt32(q); q += 4; }
          if (pos === null) { const md = top.find(b => b.type === 'mdat' && b.start >= moof.end); pos = md ? md.data : moof.end; }
          let firstFlags = null;
          if (fl & 0x4) { firstFlags = dv.getUint32(q); q += 4; }
          for (let i = 0; i < count; i++) {
            const dur = (fl & 0x100) ? dv.getUint32(q) : defDur; if (fl & 0x100) q += 4;
            const size = (fl & 0x200) ? dv.getUint32(q) : defSize; if (fl & 0x200) q += 4;
            const sfl = (fl & 0x400) ? dv.getUint32(q) : (i === 0 && firstFlags !== null ? firstFlags : defFlags); if (fl & 0x400) q += 4;
            const cto = (fl & 0x800) ? dv.getInt32(q) : 0; if (fl & 0x800) q += 4;
            tr.samples.push({ dts, dur, size, flags: sfl, cto, offset: pos });
            pos += size; dts += dur;
          }
        }
        tr.nextDts = dts;
      }
    }

    /* 트랙별 표 만들기 준비 */
    for (const tr of order) {
      const s = tr.samples;
      if (!s.length) return null;
      /* 조각 사이에 아주 짧은 틈(또는 겹침)이 있다. 다음 표본의 시작까지 이어지게 길이를 맞춰
         재생 시간이 원래 녹화 시간과 어긋나지 않게 한다 */
      const typical = s.map(x => x.dur).find(x => x > 0) || Math.round(tr.timescale / 30);
      for (let i = 0; i < s.length; i++) {
        const gap = i + 1 < s.length ? s[i + 1].dts - s[i].dts : 0;
        if (gap > 0) s[i].dur = gap;
        else if (!(s[i].dur > 0)) s[i].dur = typical;
      }
      tr.duration = s.reduce((n, x) => n + x.dur, 0);
      const all = s.every(x => ((x.flags & 0x10000) === 0));
      tr.keys = s.map((x, i) => ((x.flags & 0x10000) === 0 ? i + 1 : 0)).filter(Boolean);
      if (tr.keys.length === s.length) tr.allSync = true;
      tr.needCtts = s.some(x => x.cto !== 0);
    }

    /* mdat에 담을 순서: 두 트랙을 시간 순으로 섞는다 */
    const mix = [];
    for (const tr of order) tr.samples.forEach((x, i) => mix.push({ tr, i, t: x.dts / tr.timescale }));
    mix.sort((a, b) => a.t - b.t || (a.tr.kind === 'vide' ? -1 : 1));
    let dataLen = 0;
    for (const m of mix) { m.tr.samples[m.i].at = dataLen; dataLen += m.tr.samples[m.i].size; }

    /* moov 만들기 (mdat 시작 위치를 알아야 stco를 채우므로 두 번 쓴다) */
    const movieScale = 1000;
    const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32);
    function buildMoov(base) {
      const traks = order.map(tr => {
        const s = tr.samples;
        const durMovie = Math.round(tr.duration / tr.timescale * movieScale);
        const w = Math.round(tr.width), h = Math.round(tr.height);
        const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(tr.id), u32(0), u32(durMovie), u32(0), u32(0), u16(0), u16(0), u16(tr.kind === 'soun' ? 0x0100 : 0), u16(0), matrix, u32(w * 65536), u32(h * 65536));
        const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(tr.timescale), u32(tr.duration), u16(0x55C4), u16(0));
        const hdlr = full('hdlr', 0, 0, u32(0), str(tr.kind), u32(0), u32(0), u32(0), str(tr.kind === 'vide' ? 'VideoHandler\0' : 'SoundHandler\0'));
        const mh = tr.kind === 'vide' ? full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)) : full('smhd', 0, 0, u16(0), u16(0));
        const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
        const stsd = full('stsd', 0, 0, u32(1), tr.entry);
        const stts = full('stts', 0, 0, u32(rle(s.map(x => x.dur)).length), rle(s.map(x => x.dur)).flatMap(e => B(u32(e[0]), u32(e[1]))));
        const stsc = full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1));
        const stsz = full('stsz', 0, 0, u32(0), u32(s.length), s.map(x => u32(x.size)).flat());
        const stco = full('stco', 0, 0, u32(s.length), s.map(x => u32(base + x.at)).flat());
        const parts = [stsd, stts];
        if (tr.needCtts) {
          const neg = s.some(x => x.cto < 0), r = rle(s.map(x => x.cto));
          parts.push(full('ctts', 0, neg ? 1 : 0, u32(r.length), r.flatMap(e => B(u32(e[0]), i32(e[1])))));
        }
        if (tr.kind === 'vide' && tr.keys.length && !tr.allSync) parts.push(full('stss', 0, 0, u32(tr.keys.length), tr.keys.map(x => u32(x)).flat()));
        parts.push(stsc, stsz, stco);
        return box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', mh, dinf, box('stbl', ...parts))));
      });
      const mvDur = Math.max(...order.map(tr => Math.round(tr.duration / tr.timescale * movieScale)));
      const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(movieScale), u32(mvDur), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), matrix, u32(0), u32(0), u32(0), u32(0), u32(0), u32(0), u32(order.length + 1));
      return box('moov', mvhd, ...traks);
    }
    let moov2 = buildMoov(0);
    const base = ftyp.length + moov2.length + 8;
    moov2 = buildMoov(base);
    const headLen = ftyp.length + moov2.length;
    const out = new Uint8Array(headLen + 8 + dataLen);
    out.set(ftyp, 0); out.set(moov2, ftyp.length);
    out.set(u32(dataLen + 8), headLen); out.set(str('mdat'), headLen + 4);
    const src = u8;
    for (const m of mix) {
      const x = m.tr.samples[m.i];
      out.set(src.subarray(x.offset, x.offset + x.size), headLen + 8 + x.at);
    }
    return out;
  }

  window.FlatMp4 = { convert };
})();
