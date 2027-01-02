(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const cv = $('cv'), g = cv.getContext('2d', { alpha: false });
  const PHONE = matchMedia('(pointer: coarse)').matches;
  const photos = [];           // 사진 {id,name,canvas}, 동영상은 {film,file,mode,dur,from,to,url,gain}도 있다
  let musicBuf = null, actx = null, run = null, outUrl = null, prepared = [], prepKey = '', nextId = 1, loading = 0;

  const say = (msg, bad) => { $('status').textContent = msg; $('status').classList.toggle('warn', !!bad); };

  function settings() {
    const { o, unknown } = Render.parsePrompt($('prompt').value);
    const n = parseFloat($('sec').value);
    const textOnly = !photos.length;
    let script = $('script').value;
    /* 프롬프트만 적었으면 지시가 아닌 말을 화면에 보일 문구로 쓴다 */
    const fromPrompt = textOnly && !script.trim() && !$('fixed').value.trim() && unknown.length > 0;
    if (fromPrompt) script = unknown.join('\n');
    return {
      voice: $('voice').value, voiceTime, textOnly, fromPrompt, effect: o.effect || '', unknown: fromPrompt ? [] : unknown, understood: Object.keys(o).length,
      items: photos.map(x => x.film ? x.to - x.from : 0), fit: photos.some(x => x.film), script, fixed: $('fixed').value.trim(),
      ratio: o.ratio || $('ratio').value, flow: o.flow || $('flow').value,
      sec: o.sec || Math.min(20, Math.max(2, n || 5)),
      size: o.size || 1, speed: o.speed || 1, still: !!o.still,
      depth: o.depth !== undefined ? o.depth : $('depth').value === 'on',
      filter: o.filter || '', fixedPos: o.fixedPos || 'top'
    };
  }

  function ready() {
    const p = Render.plan(settings());
    const key = [p.W, p.H, p.filter, p.depth && !p.still, photos.map(x => x.id + (x.mask ? 'm' : '')).join()].join('|');
    if (key !== prepKey) {
      prepared = photos.map(x => {
        if (x.mask && p.depth && !p.still) {
          const { man, back, top } = Depth.split(x.canvas, x.mask);
          const plate = Render.compose(back, back.width, back.height, p.W, p.H, p.filter);
          return { image: () => plate, man: Render.composeMan(man, top, p.W, p.H, p.filter) };
        }
        const still = Render.compose(x.canvas, x.canvas.width, x.canvas.height, p.W, p.H, p.filter);
        if (!x.film) return { image: () => still };
        const v = x.film, live = document.createElement('canvas');
        return { steady: x.mode === 'overlay', image: () => run && v.readyState >= 2 ? Render.compose(v, v.videoWidth, v.videoHeight, p.W, p.H, p.filter, live) : still };
      });
      prepKey = key;
    }
    return p;
  }

  const hasText = p => p.lines.length > 0 || !!p.fixed;
  function refresh() {
    if (run) return;
    const p = ready();
    if (cv.width !== p.W || cv.height !== p.H) { cv.width = p.W; cv.height = p.H; }
    Render.draw(g, p, prepared, Math.min(p.total / 2, 2.5));
    $('length').textContent = photos.length || hasText(p) ? '예상 길이 ' + Math.round(p.total) + '초 (' + (countText() || '문구만으로 만드는 영상') + ')' : '사진이나 동영상을 넣거나 문구를 적으면 여기에 미리보기가 나옵니다.';
    const info = [];
    if (p.fromPrompt) info.push('적은 말을 화면에 보일 문구로 씁니다: ' + p.lines.join(' / ') + '.');
    if (p.understood) info.push('지시사항을 반영했습니다. 아래 선택보다 지시사항이 우선합니다.');
    if (p.unknown.length) info.push('알아듣지 못해 반영하지 않은 말: ' + p.unknown.join(', '));
    if (p.switched) info.push('문구가 동영상보다 길어서 자막을 한 문장씩 보여 줍니다.');
    if (p.voiceCut) info.push('음성이 동영상보다 길어서 끝부분이 잘립니다. 문구를 줄여 주세요.');
    if (p.voice !== 'none' && !p.lines.length && p.fixed) info.push('음성은 흐르는 문구만 읽습니다. 고정 문구는 읽지 않습니다.');
    if (p.rush) info.push('그래도 자막이 빠르게 지나갑니다. 문구를 줄이면 읽기 편합니다.');
    $('promptInfo').textContent = info.join(' ');
    $('promptInfo').classList.toggle('warn', p.unknown.length > 0);
    if (p.depth && !p.still) findPeople();
    $('play').disabled = $('save').disabled = !(photos.length || hasText(p)) || loading > 0;
  }

  /* 아직 살펴보지 않은 사진에서 사람을 찾는다. 안 되면 확대와 이동만으로 움직인다 */
  async function findPeople() {
    if (loading) return;
    const todo = photos.filter(x => !x.film && x.mask === undefined);
    if (!todo.length) return;
    loading++;
    try {
      for (const x of todo) {
        if (!photos.includes(x)) continue;
        x.mask = null;
        x.mask = await Depth.mask(x.canvas, say);
      }
      const done = photos.filter(x => x.mask).length, all = photos.filter(x => !x.film).length;
      say(done ? '사진 ' + all + '장 중 ' + done + '장에 입체 효과를 넣었습니다.' : '뚜렷한 인물을 찾지 못해 확대와 이동으로 움직입니다.');
    } catch (e) {
      photos.forEach(x => { if (x.mask === undefined) x.mask = null; });
      say('입체 효과를 쓰지 못해 확대와 이동으로 움직입니다. ' + e.message, true);
    }
    loading--;
    refresh();
  }

  function countText() {
    const f = photos.filter(x => x.film).length, n = photos.length - f;
    return [n && '사진 ' + n + '장', f && '동영상 ' + f + '개'].filter(Boolean).join(', ');
  }

  /* 동영상 */
  const isFilm = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|avi|wmv)$/i.test(f.name);
  const wait = (el, name) => new Promise((ok, no) => {
    const timer = setTimeout(() => end(no), 20000);
    const good = () => end(ok), fail = () => end(no);
    function end(fn) { clearTimeout(timer); el.removeEventListener(name, good); el.removeEventListener('error', fail); fn(el.error || undefined); }
    el.addEventListener(name, good); el.addEventListener('error', fail);
  });
  const seek = (v, t) => { const w = wait(v, 'seeked'); v.currentTime = t; return w; };
  /* mode: 'overlay'는 기존 동영상에 자막만 추가, 'remix'는 필요한 구간만 골라 새로 편집 */
  async function loadFilm(f, mode, from, to) {
    const v = document.createElement('video'), url = URL.createObjectURL(f);
    try {
      v.preload = 'auto'; v.playsInline = true;
      const w = wait(v, 'loadeddata');
      v.src = url;
      await w;
      if (!isFinite(v.duration)) await seek(v, 1e7);   // 길이가 적혀 있지 않은 파일
      const dur = isFinite(v.duration) ? v.duration : v.currentTime;
      if (!v.videoWidth || !(dur > 0.2)) throw new Error('no picture');
      from = from || 0; to = Math.min(dur, to || dur);
      await seek(v, from + Math.min(1, (to - from) / 2));
      const c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      await seek(v, from);
      const ac = audio(), gain = ac.createGain();
      ac.createMediaElementSource(v).connect(gain);
      return { id: nextId++, name: f.name, canvas: c, film: v, file: f, mode, dur, from, to, url, gain };
    } catch (e) { v.removeAttribute('src'); URL.revokeObjectURL(url); throw e; }
  }
  /* 활용한 제작: 긴 동영상은 고르게 네 장면을 4초씩 뽑아 두고, 사용자가 고치게 한다 */
  async function addFilm(f, mode) {
    const first = await loadFilm(f, mode);
    if (mode === 'overlay') {
      if (!photos.length) $('ratio').value = first.film.videoHeight > first.film.videoWidth ? 'v' : 'h';
      photos.push(first); return;
    }
    if (first.dur <= 20) { photos.push(first); return; }
    release(first);
    for (let i = 0; i < 4; i++) {
      const a = Math.round((first.dur * (i + 0.5) / 4 - 2) * 10) / 10;
      photos.push(await loadFilm(f, mode, a, a + 4));
    }
  }
  function askMode() {
    return new Promise(ok => {
      const d = $('modeAsk');
      d.returnValue = '';
      d.onclose = () => ok(d.returnValue || 'cancel');
      d.showModal();
    });
  }
  async function setRange(x, from, to) {
    from = Math.max(0, Math.min(from || 0, x.dur - 1));
    to = Math.min(x.dur, Math.max(to || x.dur, from + 1));
    x.from = from; x.to = to;
    loading++; refresh();
    try {
      await seek(x.film, from + Math.min(1, (to - from) / 2));
      x.canvas.getContext('2d').drawImage(x.film, 0, 0);
      await seek(x.film, from);
    } catch (e) { say('동영상 구간을 옮기지 못했습니다.', true); }
    x.id = nextId++;
    loading--; listPhotos();
  }
  async function moreRange(x) {
    if (run || loading) return;
    const from = x.to + 1 <= x.dur ? x.to : 0;
    loading++; refresh();
    try { const y = await loadFilm(x.file, 'remix', from, Math.min(x.dur, from + 4)); photos.splice(photos.indexOf(x) + 1, 0, y); }
    catch (e) { say('구간을 더 넣지 못했습니다.', true); }
    loading--; listPhotos();
  }
  /* 지금 보이는 동영상만 재생하고, 지나간 것은 처음으로 되감아 둔다 */
  function syncFilms(p, t) {
    const on = Render.visible(p, t), last = p.slots[on[on.length - 1]];
    const shown = on.map(i => p.slots[i].item);
    photos.forEach((x, i) => {
      if (!x.film) return;
      const v = x.film;
      if (!shown.includes(i)) { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - x.from) > 0.05 && !v.seeking) v.currentTime = x.from; x.slot = null; return; }
      if (i === last.item && x.slot !== last) {
        if (Math.abs(v.currentTime - x.from) > 0.05) v.currentTime = x.from;
        x.slot = last;
        v.play().catch(() => {});
      }
    });
  }
  function stopFilms() {
    photos.forEach(x => { if (x.film) { x.film.pause(); x.film.currentTime = x.from; x.slot = null; x.gain.disconnect(); } });
  }
  const drop = i => release(photos.splice(i, 1)[0]);
  function release(x) {
    if (x.film) { x.film.removeAttribute('src'); x.film.load(); URL.revokeObjectURL(x.url); }
  }

  /* 사진 */
  async function addPhotos(files) {
    if (run) return;
    const bad = [];
    let mode = '';
    if (files.some(isFilm)) {
      mode = await askMode();
      if (mode === 'cancel') files = files.filter(f => !isFilm(f));
    }
    loading++; refresh(); say('파일을 불러오는 중입니다.');
    for (const f of files) {
      if (isFilm(f)) { try { await addFilm(f, mode); } catch (e) { bad.push(f.name); } continue; }
      const url = URL.createObjectURL(f);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();     // 휴대폰 사진의 회전 정보도 반영된다
        const k = Math.min(1, (PHONE ? 1600 : 2400) / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        photos.push({ id: nextId++, name: f.name, canvas: c });
      } catch (e) { bad.push(f.name); }
      URL.revokeObjectURL(url);
    }
    loading--;
    say(bad.length ? '열 수 없는 파일이 있습니다: ' + bad.join(', ') + '. 사진은 JPG나 PNG, 동영상은 MP4(H.264)로 바꿔서 넣어 주세요.' : '', true);
    listPhotos();
  }

  function listPhotos() {
    const ol = $('thumbs');
    ol.textContent = '';
    photos.forEach((ph, i) => {
      const li = document.createElement('li'), t = document.createElement('canvas'), bar = document.createElement('div');
      t.width = 220; t.height = 152; t.title = ph.name + (ph.film ? ' (동영상 ' + Math.round(ph.dur) + '초)' : '');
      const k = Math.max(220 / ph.canvas.width, 152 / ph.canvas.height), w = ph.canvas.width * k, h = ph.canvas.height * k;
      t.getContext('2d').drawImage(ph.canvas, (220 - w) / 2, (152 - h) / 2, w, h);
      if (ph.film) {
        const q = t.getContext('2d');
        q.fillStyle = 'rgba(0,0,0,.65)'; q.fillRect(0, 116, 220, 36);
        q.fillStyle = '#fff'; q.font = '22px "Malgun Gothic",sans-serif'; q.fillText('동영상 ' + (ph.mode === 'remix' ? '구간 ' : '') + Math.round(ph.to - ph.from) + '초', 10, 142);
      }
      const btn = (label, name, off, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.disabled = off || !!run;
        b.setAttribute('aria-label', (i + 1) + '번째 ' + (ph.film ? '동영상 ' : '사진 ') + name); b.title = name;
        b.onclick = () => { if (!run) { fn(); listPhotos(); } };
        bar.append(b);
      };
      btn('◀', '앞으로', i === 0, () => photos.splice(i - 1, 0, photos.splice(i, 1)[0]));
      btn('✕', '빼기', false, () => drop(i));
      btn('▶', '뒤로', i === photos.length - 1, () => photos.splice(i + 1, 0, photos.splice(i, 1)[0]));
      li.append(t, bar);
      if (ph.mode === 'remix') {
        const box = document.createElement('p'), more = document.createElement('button');
        const field = (key, name) => {
          const n = document.createElement('input');
          n.type = 'number'; n.min = 0; n.max = Math.floor(ph.dur * 10) / 10; n.step = 0.1; n.value = Math.round(ph[key] * 10) / 10;
          n.disabled = !!run; n.setAttribute('aria-label', (i + 1) + '번째 동영상 ' + name + '(초)');
          n.onchange = () => setRange(ph, key === 'from' ? +n.value : ph.from, key === 'to' ? +n.value : ph.to);
          return n;
        };
        box.className = 'range';
        box.append(field('from', '시작'), '~', field('to', '끝'), '초');
        more.type = 'button'; more.textContent = '구간 추가'; more.disabled = !!run; more.className = 'more';
        more.onclick = () => moreRange(ph);
        li.append(box, more);
      }
      ol.append(li);
    });
    $('filmBox').hidden = !photos.some(x => x.film);
    refresh();
  }

  $('photos').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addPhotos(f); };
  addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
  addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); if (e.dataTransfer.files.length) addPhotos([...e.dataTransfer.files]); });
  $('depth').onchange = () => { photos.forEach(x => { if (x.mask === null) x.mask = undefined; }); refresh(); };
  ['script', 'fixed', 'prompt', 'ratio', 'flow', 'sec'].forEach(id => $(id).addEventListener('input', refresh));

  /* 음악 */
  const audio = () => actx || (actx = new AudioContext());
  $('music').onchange = async e => {
    musicBuf = null;
    const f = e.target.files[0];
    $('musicClear').hidden = !f;
    if (!f) return;
    loading++; refresh();
    try { musicBuf = await audio().decodeAudioData(await f.arrayBuffer()); say('배경음악을 넣었습니다.'); }
    catch (err) { e.target.value = ''; $('musicClear').hidden = true; say('이 음악 파일은 열 수 없습니다. MP3 파일로 넣어 주세요.', true); }
    loading--; refresh();
  };
  $('musicClear').onclick = () => { musicBuf = null; $('music').value = ''; $('musicClear').hidden = true; };

  /* 음성 */
  const voiceTime = line => {
    const b = Voice.get($('voice').value, line);
    return b ? b.duration : b === null ? 0 : line.length / 6 + 0.4;
  };
  /* 큰 파일을 내려받기 전에 반드시 와이파이 안내를 보여 준다 */
  async function wifiOk() {
    if (await Voice.ready()) return true;
    const d = $('wifiAsk');
    d.returnValue = '';
    const ok = await new Promise(r => { d.onclose = () => r(d.returnValue === 'ok'); d.showModal(); });
    if (ok && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return ok;
  }
  function voiceUi() {
    const v = $('voice').value;
    $('voiceBox').hidden = v === 'none';
    $('voiceInfo').textContent = '무료 AI 음성입니다. 처음 한 번 인터넷에서 음성 프로그램 약 400MB를 내려받습니다. 문구는 이 기기 안에서만 처리됩니다.';
  }
  $('voice').onchange = () => { voiceUi(); refresh(); };
  $('voiceTest').onclick = async () => {
    if (run || loading) return;
    const ac = audio(), kind = $('voice').value, line = ready().lines[0] || '진심으로 축하합니다';
    ac.resume();
    loading++; $('voiceTest').disabled = $('voice').disabled = true; refresh();
    try {
      if (!await wifiOk()) say('음성 파일을 내려받지 않았습니다. 와이파이에 연결한 뒤 다시 눌러 주세요.', true);
      else {
        await Voice.make(kind, [line], ac, say, () => false);
        say('');
        const n = ac.createBufferSource(); n.buffer = Voice.get(kind, line); n.connect(ac.destination); n.start();
      }
    } catch (e) { say('음성을 만들지 못했습니다: ' + e.message, true); }
    loading--; $('voiceTest').disabled = $('voice').disabled = false; refresh();
  };

  /* 저장한 파일의 소리를 풀어 보고 실제로 들리는지 살펴본다. 소리가 없거나 풀지 못하면 null */
  async function soundLevel(blob) {
    try {
      const buf = await audio().decodeAudioData(await blob.arrayBuffer());
      const d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / 480000));
      let sum = 0, n = 0;
      for (let i = 0; i < d.length; i += step) { sum += d[i] * d[i]; n++; }
      return n ? Math.sqrt(sum / n) : null;
    } catch (e) { return null; }
  }

  /* 다른 탭을 보고 있어도 느려지지 않도록 작업자(Worker)가 박자를 맞춘다 */
  function ticker(fn) {
    const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},1000/30)'], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  }

  function lock(on) {
    document.querySelectorAll('.inputs input,.inputs textarea,.inputs select,.inputs button').forEach(x => { x.disabled = on; });
    if (!on) { listPhotos(); voiceUi(); }
  }

  /* 어디서나 열리는 H.264 MP4를 먼저 쓰고, 안 되면 다른 형식을 쓴다 */
  const types = sound => (sound
    ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1.640028,opus']
    : ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E028', 'video/mp4;codecs=avc1']
  ).concat(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']).filter(t => MediaRecorder.isTypeSupported(t));

  /* 녹화 장치는 처음 켤 때 1초쯤 멈춘다. 버릴 녹화를 잠깐 해서 미리 깨워 둔다.
     브라우저가 된다고 답해도 실제로 녹화하면 곧바로 오류가 나는 형식이 있어(윈도우 크롬의 MP4+AAC 등)
     차례로 해 보고, 실제로 영상 데이터가 나오는 형식을 돌려준다. 하나도 안 되면 null */
  async function warmUp(stream, vtrack, sound, p) {
    for (const mime of types(sound)) {
      let r, got = 0, bad = false;
      try { r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10e6 }); } catch (e) { continue; }
      r.ondataavailable = e => { if (e.data.size) got += e.data.size; };
      const ended = new Promise(ok => { r.onstop = ok; r.onerror = () => { bad = true; ok(); }; });
      try { r.start(200); } catch (e) { continue; }
      const t0 = performance.now();
      await new Promise(done => {
        const off = ticker(() => {
          const t = performance.now() - t0;
          Render.draw(g, p, prepared, (t / 1000) * 0.4);
          if (vtrack) vtrack.requestFrame();
          if (bad || (got && t > 1500) || t > 4000) { off(); done(); }
        });
      });
      if (r.state !== 'inactive') { try { r.stop(); } catch (e) { /* 이미 끝났다 */ } }
      await ended;
      if (!bad && got) return mime;
    }
    return null;
  }

  async function start(recording) {
    if (run || loading || !(photos.length || hasText(ready()))) return;
    const me = run = { recording, cancelled: false, stop: null };
    lock(true);
    /* 휴대폰은 버튼을 누른 순간에만 소리 재생을 허락하므로 미리 한 번 재생해 둔다 */
    photos.forEach(x => { if (x.film) x.film.play().then(() => { if (!x.slot) x.film.pause(); }, () => {}); });
    let awake = null, hold = null;
    $('play').disabled = true; $('save').disabled = true;
    try {
      const ac = audio();
      await ac.resume();
      /* 처음으로 소리를 켜는 직후에는 소리 시계가 바로 돌지 않는다. 시계가 돌기 전에 녹화를 시작하면
         소리가 빈 채로(소리 트랙 없이) 저장될 수 있어, 시계가 움직일 때까지 잠깐 기다린다 */
      const c0 = ac.currentTime;
      for (let i = 0; i < 40 && ac.currentTime === c0; i++) await new Promise(r => setTimeout(r, 50));
      let p = ready();
      const button = recording ? $('save') : $('play');
      if (p.voice !== 'none' && p.lines.length) {
        if (!await wifiOk()) { say('음성 파일을 내려받지 않았습니다. 와이파이에 연결한 뒤 다시 누르거나, 음성을 없음으로 바꿔 주세요.', true); return; }
        button.disabled = false; button.textContent = '취소';
        await Voice.make(p.voice, p.lines, ac, say, () => me.cancelled);
        if (me.cancelled) { say('취소했습니다.'); return; }
        p = ready();     // 실제 음성 길이로 자막 시간을 다시 맞춘다
      }
      cv.width = p.W; cv.height = p.H;
      Render.draw(g, p, prepared, 0);
      const films = photos.filter(x => x.film), keep = $('filmSound').checked, sound = !!musicBuf || !!p.says || (films.length > 0 && keep);
      let hiddenOnce = false;
      let rec = null, chunks = [], recDone = null, dest = null, stream = null, vtrack = null;
      if (recording) {
        if (!window.MediaRecorder) throw new Error('이 브라우저는 영상 저장을 지원하지 않습니다. 크롬이나 엣지에서 열어 주세요.');
        dest = ac.createMediaStreamDestination();
        /* 그림을 그릴 때마다 requestFrame()으로 한 장씩 넘긴다.
           fps를 정해 자동으로 넘기게 하면, 그림이 느린 컴퓨터에서는 프레임마다 1/30초씩 채워져
           영상 길이가 실제보다 짧아진다(51초를 찍었는데 20초짜리 영상이 되고 마지막 동영상이 사라짐) */
        stream = cv.captureStream(0);
        vtrack = stream.getVideoTracks()[0];
        if (sound) {
          dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
          /* 사진만 나오는 구간처럼 소리가 없는 동안에도 녹화기의 소리 길이 끊기지 않게, 들리지 않는 0 신호를 계속 흘려보낸다.
             윈도우 크롬은 소리가 비어 있는 동안 녹화가 멈춰 버려 뒷부분(특히 마지막 동영상)이 저장되지 않는다.
             준비(워밍업) 녹화 때부터 흘려보내야 소리가 필요한 형식(MP4+AAC 등)의 결함도 미리 가려낼 수 있다 */
          hold = ac.createConstantSource(); hold.offset.value = 0; hold.connect(dest); hold.start();
        }
        say('녹화를 준비하는 중입니다.');
        const mime = await warmUp(stream, vtrack, sound, p);
        if (me.cancelled) { stream.getTracks().forEach(t => t.stop()); say('저장을 취소했습니다.'); return; }
        if (!mime) throw new Error('이 브라우저는 영상 저장을 지원하지 않습니다. 크롬이나 엣지에서 열어 주세요.');
        Render.draw(g, p, prepared, 0);
        rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10e6, audioBitsPerSecond: 192e3 });
        rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        recDone = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = e => no(e.error || new Error('녹화 오류')); });
        recDone.catch(() => { if (me.stop) me.stop(); });
        rec.start(1000);
        if (vtrack) vtrack.requestFrame();
      }
      const out = recording ? dest : ac.destination, t0 = ac.currentTime + 0.05;
      let src = null;
      const voices = [], bed = ac.createGain();     // bed: 음악과 동영상 소리. 음성이 나올 때 줄인다
      bed.connect(out);
      films.forEach(x => { x.gain.gain.value = keep ? 1 : 0; x.gain.connect(bed); });
      (p.says || []).forEach(v => {
        const buffer = Voice.get(p.voice, v.line);
        if (!buffer || v.at >= p.total) return;
        const n = ac.createBufferSource();
        n.buffer = buffer; n.connect(out);
        n.start(t0 + v.at); n.stop(t0 + Math.min(p.total, v.at + buffer.duration));
        bed.gain.setTargetAtTime(0.25, Math.max(t0, t0 + v.at - 0.3), 0.12);
        bed.gain.setTargetAtTime(1, t0 + v.at + buffer.duration + 0.1, 0.25);
        voices.push(n);
      });
      if (musicBuf) {
        src = ac.createBufferSource(); src.buffer = musicBuf; src.loop = true;
        const gain = ac.createGain();
        /* 동영상 소리가 나오는 동안에는 음악을 줄인다 */
        const fade = ac.createGain();
        p.slots.forEach(s => gain.gain.setTargetAtTime(keep && photos[s.item] && photos[s.item].film ? 0.2 : 0.8, t0 + s.at, s.at ? 0.3 : 0.001));
        fade.gain.setValueAtTime(1, t0 + Math.max(0, p.total - 2));
        fade.gain.linearRampToValueAtTime(0, t0 + p.total);
        src.connect(gain); gain.connect(fade); fade.connect(bed);
        src.start(t0);
      }
      $('bar').hidden = false;
      button.disabled = false; button.textContent = recording ? '저장 취소' : '멈추기';
      if (recording) { $('result').hidden = true; say('영상을 저장하는 중입니다. 약 ' + Math.ceil(p.total) + '초 걸립니다. ' + (films.length || PHONE ? '끝날 때까지 이 창을 화면에 띄워 두세요.' : '이 창을 닫지 마세요.')); }
      else say('');
      try { awake = await navigator.wakeLock.request('screen'); } catch (e) { /* 없어도 된다 */ }
      const w0 = performance.now();
      await new Promise(done => {
        const off = ticker(() => {
          const t = (performance.now() - w0) / 1000;
          if (document.hidden) hiddenOnce = true;
          if (t < p.total) syncFilms(p, t);
          Render.draw(g, p, prepared, Math.min(t, p.total));
          if (vtrack) vtrack.requestFrame();
          $('bar').value = Math.min(1, t / p.total);
          if (t >= p.total) me.stop();
        });
        me.stop = () => { off(); done(); };
      });
      if (src) src.stop();
      voices.forEach(n => { try { n.stop(); } catch (e) { /* 이미 끝남 */ } });
      if (rec) {
        if (rec.state !== 'inactive') rec.stop();
        await recDone;
        stream.getTracks().forEach(t => t.stop());
        if (me.cancelled) say('저장을 취소했습니다.');
        else {
          const type = rec.mimeType || mime, ext = /mp4/.test(type) ? 'mp4' : 'webm';
          let blob = new Blob(chunks, { type: type.split(';')[0] });
          /* 녹화기가 만든 조각(fMP4) 파일은 윈도우 기본 미디어 플레이어에서 영상만 나오고 소리가 빠지는 일이 있다.
             샘플은 그대로 두고 어디서나 열리는 보통 MP4로 다시 엮는다 */
          if (ext === 'mp4' && window.FlatMp4) {
            try {
              const flat = FlatMp4.convert(new Uint8Array(await blob.arrayBuffer()));
              if (flat) blob = new Blob([flat], { type: 'video/mp4' });
            } catch (e) { /* 다시 엮지 못하면 녹화기가 만든 파일을 그대로 쓴다 */ }
          }
          if (outUrl) URL.revokeObjectURL(outUrl);
          outUrl = URL.createObjectURL(blob);
          const d = new Date(), z = n => String(n).padStart(2, '0');
          const name = '축하영상_' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '_' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds()) + '.' + ext;
          $('out').src = outUrl; $('link').href = outUrl; $('link').download = name;
          const file = new File([blob], name, { type: blob.type });
          $('share').hidden = !(PHONE && navigator.canShare && navigator.canShare({ files: [file] }));
          $('share').onclick = () => navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') say('공유하지 못했습니다. 내려받기를 이용해 주세요.', true); });
          $('result').hidden = false;
          $('link').click();
          const note = ext === 'webm' ? ' 이 브라우저는 MP4 저장을 지원하지 않아 WEBM 형식입니다.' : !/avc/.test(type) || /opus/.test(type) ? ' 이 브라우저에서 만든 형식은 일부 재생기에서 열리지 않을 수 있습니다.' : '';
          say('완성했습니다. 다운로드 폴더에 ' + name + ' 파일로 저장됩니다.' + note + ((films.length || PHONE) && hiddenOnce ? ' 저장 중에 화면이 가려져 영상이 끊겼을 수 있으니 확인해 주세요.' : ''));
          const meNow = me;
          if (sound) soundLevel(blob).then(rms => {
            if (run !== meNow && run !== null) return;     // 그사이 다른 저장을 시작했으면 건드리지 않는다
            if (rms === null || rms < 0.001) say('완성했습니다. 다운로드 폴더에 ' + name + ' 파일로 저장됩니다.' + note + ' 다만 저장된 파일의 소리가 확인되지 않았습니다. 영상에서 소리가 안 들리면 한 번 더 저장해 보시고, 그래도 안 되면 알려 주세요.', true);
          });
        }
      }
    } catch (e) {
      const enc = e && e.name === 'EncodingError';
      say(enc ? '문제가 생겼습니다: 이 브라우저가 영상 형식을 만들지 못했습니다. 크롬을 최신으로 바꾸거나 다른 브라우저에서 다시 시도해 주세요.' : '문제가 생겼습니다: ' + e.message, true);
    }
    finally {
      if (hold) { try { hold.stop(); } catch (e) { /* 이미 끝났다 */ } }
      stopFilms();
      if (awake) awake.release().catch(() => {});
      run = null;
      $('bar').hidden = true; $('bar').value = 0;
      $('play').textContent = '미리보기'; $('save').textContent = '영상 저장';
      lock(false);
    }
  }
  const toggle = rec => () => { if (run) { run.cancelled = true; if (run.stop) run.stop(); } else start(rec); };
  $('play').onclick = toggle(false);
  $('save').onclick = toggle(true);
  addEventListener('beforeunload', e => { if (run && run.recording) e.preventDefault(); });

  voiceUi(); refresh();
})();
