/* 무료 AI 음성: 브라우저 안에서 문구를 소리로 바꾼다. 문구는 밖으로 나가지 않는다.
   음성 모델: Supertonic 3 (OpenRAIL-M, Supertone Inc.). 처리 순서는 공개 예제(MIT, (c) 2025 Supertone Inc.)를 따랐다.
   실행 부품: ONNX Runtime Web (MIT, Microsoft) */
(function () {
  'use strict';
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
  const ORT_HASH = 'sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8';
  const MODEL = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';
  const STYLE = { male: 'voice_styles/M1.json', female: 'voice_styles/F1.json' };
  const STEPS = 8, SPEED = 1.0;
  const cache = new Map(), styles = {};
  let engine = null;

  /* 내려받은 파일은 브라우저에 보관해 다음부터는 바로 쓴다 */
  function db(mode, fn) {
    return new Promise((ok, no) => {
      const q = indexedDB.open('celebration-voice', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('files');
      q.onerror = () => no(q.error);
      q.onsuccess = () => {
        try {
          const tx = q.result.transaction('files', mode), a = fn(tx.objectStore('files'));
          tx.oncomplete = () => { ok(a.result); q.result.close(); };
          tx.onabort = tx.onerror = () => { no(tx.error); q.result.close(); };
        } catch (e) { no(e); }
      };
    });
  }
  async function getFile(path, tell) {
    const url = MODEL + path;
    try { const hit = await db('readonly', s => s.get(url)); if (hit) return hit; } catch (e) { /* 보관함을 못 쓰면 새로 받는다 */ }
    let res;
    try { res = await fetch(url); } catch (e) { throw new Error('음성 파일을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
    if (!res.ok) throw new Error('음성 파일을 내려받지 못했습니다. (' + res.status + ')');
    const all = +res.headers.get('content-length') || 0, reader = res.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (got > 1e6) tell('음성 프로그램을 내려받는 중입니다(처음 한 번). ' + Math.round(got / 1e6) + (all ? ' / ' + Math.round(all / 1e6) : '') + ' MB');
    }
    const buf = await new Blob(parts).arrayBuffer();
    try { await db('readwrite', s => s.put(buf, url)); } catch (e) { /* 공간이 모자라면 보관하지 않는다 */ }
    return buf;
  }
  const json = buf => JSON.parse(new TextDecoder().decode(buf));

  function script() {
    return window.ort ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = ORT + 'ort.wasm.min.js'; s.integrity = ORT_HASH; s.crossOrigin = 'anonymous';
      s.onload = ok; s.onerror = () => { s.remove(); no(new Error('음성 부품을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
      document.head.append(s);
    });
  }
  async function load(tell) {
    await script();
    ort.env.wasm.wasmPaths = ORT;
    ort.env.wasm.numThreads = 1;
    const e = { cfg: json(await getFile('onnx/tts.json', tell)), index: json(await getFile('onnx/unicode_indexer.json', tell)) };
    for (const [k, f] of [['dur', 'duration_predictor'], ['enc', 'text_encoder'], ['vec', 'vector_estimator'], ['voc', 'vocoder']]) {
      const buf = await getFile('onnx/' + f + '.onnx', tell);
      tell('음성 프로그램을 준비하는 중입니다.');
      e[k] = await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }
    return e;
  }
  async function style(kind, tell) {
    if (!styles[kind]) {
      const j = json(await getFile(STYLE[kind], tell)), t = x => new ort.Tensor('float32', new Float32Array(x.data.flat(Infinity)), x.dims);
      styles[kind] = { ttl: t(j.style_ttl), dp: t(j.style_dp) };
    }
    return styles[kind];
  }

  function clean(text) {
    let s = text.normalize('NFKD').replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
      .replace(/[–‑—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’´`]/g, "'").replace(/[_\[\]|\/#→←~]/g, ' ').replace(/[♥☆♡★©\\]/g, '')
      .replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(s)) return '';
    if (!/[.!?;:,'")\]}…]$/.test(s)) s += '.';
    return '<ko>' + s + '</ko>';
  }

  async function speak(e, st, text) {
    const T = (type, data, dims) => new ort.Tensor(type, data, dims);
    const n = text.length, rate = e.cfg.ae.sample_rate;
    const ids = T('int64', BigInt64Array.from({ length: n }, (_, i) => { const c = text.charCodeAt(i); return BigInt(c < e.index.length ? e.index[c] : -1); }), [1, n]);
    const mask = T('float32', new Float32Array(n).fill(1), [1, 1, n]);
    const sec = (await e.dur.run({ text_ids: ids, style_dp: st.dp, text_mask: mask })).duration.data[0] / SPEED;
    const emb = (await e.enc.run({ text_ids: ids, style_ttl: st.ttl, text_mask: mask })).text_emb;
    const chunk = e.cfg.ae.base_chunk_size * e.cfg.ttl.chunk_compress_factor, dim = e.cfg.ttl.latent_dim * e.cfg.ttl.chunk_compress_factor;
    const len = Math.max(1, Math.ceil(Math.floor(sec * rate) / chunk)), one = v => T('float32', new Float32Array([v]), [1]);
    let x = Float32Array.from({ length: dim * len }, () => Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random()));
    const lm = T('float32', new Float32Array(len).fill(1), [1, 1, len]);
    for (let i = 0; i < STEPS; i++) {
      x = (await e.vec.run({ noisy_latent: T('float32', x, [1, dim, len]), text_emb: emb, style_ttl: st.ttl, latent_mask: lm, text_mask: mask, current_step: one(i), total_step: one(STEPS) })).denoised_latent.data;
      await new Promise(r => setTimeout(r));   // 화면이 멈추지 않게 잠깐 쉰다
    }
    const wav = (await e.voc.run({ latent: T('float32', x, [1, dim, len]) })).wav_tts.data;
    return { pcm: Float32Array.from(wav.subarray(0, Math.min(wav.length, Math.floor(sec * rate)))), rate };
  }

  const key = (kind, line) => kind + '|' + line;
  /* 문장마다 AudioBuffer를 만든다. 읽을 글자가 없는 줄은 null */
  async function make(kind, lines, ac, tell, stopped) {
    for (let i = 0; i < lines.length; i++) {
      if (cache.has(key(kind, lines[i]))) continue;
      const text = clean(lines[i]);
      if (!text) { cache.set(key(kind, lines[i]), null); continue; }
      if (!engine) { tell('음성 프로그램을 준비하는 중입니다.'); engine = await load(tell); }
      const st = await style(kind, tell);
      if (stopped()) return;
      tell('음성을 만드는 중입니다. ' + (i + 1) + ' / ' + lines.length);
      const { pcm, rate } = await speak(engine, st, text);
      if (stopped()) return;
      const b = ac.createBuffer(1, pcm.length, rate);
      b.copyToChannel(pcm, 0);
      cache.set(key(kind, lines[i]), b);
    }
  }
  /* 이미 내려받아 둔 기기인지. 가장 큰 파일을 마지막에 확인한다 */
  async function ready() {
    if (engine) return true;
    try {
      for (const f of ['vocoder', 'text_encoder', 'vector_estimator']) if (!await db('readonly', s => s.getKey(MODEL + 'onnx/' + f + '.onnx'))) return false;
      return true;
    } catch (e) { return false; }
  }
  window.Voice = { make, ready, get: (kind, line) => cache.get(key(kind, line)) };
})();
