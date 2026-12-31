/* 음성과 입체 효과가 함께 쓰는 부분: 파일 내려받기와 보관, AI 실행 부품. 모든 계산은 이 기기 안에서 한다 */
(function () {
  'use strict';
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
  const ORT_HASH = 'sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8';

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
  async function file(url, tell, label) {
    try { const hit = await db('readonly', s => s.get(url)); if (hit) return hit; } catch (e) { /* 보관함을 못 쓰면 새로 받는다 */ }
    let res;
    try { res = await fetch(url); } catch (e) { throw new Error(label + '을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
    if (!res.ok) throw new Error(label + '을 내려받지 못했습니다. (' + res.status + ')');
    const all = +res.headers.get('content-length') || 0, reader = res.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (got > 1e6) tell(label + '을 내려받는 중입니다(처음 한 번). ' + Math.round(got / 1e6) + (all ? ' / ' + Math.round(all / 1e6) : '') + ' MB');
    }
    const buf = await new Blob(parts).arrayBuffer();
    try { await db('readwrite', s => s.put(buf, url)); } catch (e) { /* 공간이 모자라면 보관하지 않는다 */ }
    return buf;
  }
  const json = buf => JSON.parse(new TextDecoder().decode(buf));

  /* 실행 부품: ONNX Runtime Web (MIT, Microsoft) */
  function script() {
    return window.ort ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = ORT + 'ort.wasm.min.js'; s.integrity = ORT_HASH; s.crossOrigin = 'anonymous';
      s.onload = ok; s.onerror = () => { s.remove(); no(new Error('AI 실행 부품을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
      document.head.append(s);
    });
  }
  async function start() {
    await script();
    ort.env.wasm.wasmPaths = ORT;
    ort.env.wasm.numThreads = 1;
  }
  const session = buf => ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const has = url => db('readonly', s => s.getKey(url));
  window.AI = { file, json, start, session, has };
})();
