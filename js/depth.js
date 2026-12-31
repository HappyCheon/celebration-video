/* 입체 효과: 사진에서 사람을 찾아 배경과 나눈다. 사람의 모습은 바꾸지 않고 통째로만 움직인다.
   모델: MODNet (Apache-2.0, ZHKKKe), ONNX 변환본 Xenova/modnet */
(function () {
  'use strict';
  const MODEL = 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model_fp16.onnx';
  let net = null;

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  /* 가장 큰 사람에 비해 너무 작은 조각(그림자, 신발 등)은 배경에 남긴다 */
  function dropBits(a, w, h) {
    const id = new Int32Array(w * h), size = [0], stack = [];
    for (let s = 0; s < a.length; s++) {
      if (id[s] || a[s] < 0.1) continue;
      const n = size.length; size.push(0); id[s] = n; stack.push(s);
      while (stack.length) {
        const p = stack.pop(), x = p % w; size[n]++;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < a.length && !id[q] && a[q] >= 0.1) { id[q] = n; stack.push(q); }
      }
    }
    const big = Math.max(...size);
    for (let i = 0; i < a.length; i++) if (size[id[i]] < big * 0.12) a[i] = 0;
  }

  /* 사람 모양을 담은 캔버스(투명도)를 돌려준다. 사람이 뚜렷하지 않으면 null */
  async function mask(src, tell) {
    if (!net) {
      const buf = await AI.file(MODEL, tell, '입체 효과 프로그램');
      await AI.start();
      net = await AI.session(buf);
    }
    tell('사진에서 인물과 배경을 나누는 중입니다.');
    const k = 512 / Math.min(src.width, src.height), size = d => Math.min(1024, Math.max(32, Math.round(d * k / 32) * 32));
    const w = size(src.width), h = size(src.height), c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h), n = w * h, x = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) x[j * n + i] = px.data[i * 4 + j] / 127.5 - 1;
    const out = await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) });
    const a = Float32Array.from(out[net.outputNames[0]].data);
    dropBits(a, w, h);
    let full = 0, soft = 0;
    for (const v of a) { if (v > 0.5) full++; if (v > 0.1 && v < 0.9) soft++; }
    /* 사람이 없거나 화면을 꽉 채우거나 경계가 흐릿하면 쓰지 않는다 */
    if (full < n * 0.03 || full > n * 0.85 || soft > full * 0.13) return null;
    for (let i = 0; i < n; i++) { px.data[i * 4] = px.data[i * 4 + 1] = px.data[i * 4 + 2] = 0; px.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, (a[i] - 0.06) / 0.9)) * 255); }
    g.putImageData(px, 0, 0);
    c.top = a.findIndex(v => v > 0.5) / n;   // 머리 꼭대기의 높이(0~1)
    return c;
  }

  /* 사람만 오려 낸 그림과, 사람 자리를 주변 색으로 메운 배경 */
  function split(src, m) {
    const w = src.width, h = src.height, man = canvas(w, h), g = man.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingQuality = 'high';
    g.drawImage(m, 0, 0, w, h);
    /* 사람 둘레를 조금 넓게 지운다 */
    const hole = canvas(w, h), q = hole.getContext('2d'), r = Math.max(w, h) * 0.012;
    q.drawImage(src, 0, 0);
    q.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 12; i++) q.drawImage(m, Math.cos(i / 6 * Math.PI) * r, Math.sin(i / 6 * Math.PI) * r, w, h);
    q.drawImage(m, 0, 0, w, h);
    /* 작게 줄인 그림일수록 멀리 번진다. 가장 작은 것부터 겹쳐 빈 곳을 메운다 */
    const back = canvas(w, h), b = back.getContext('2d'), steps = [];
    let cur = hole;
    while (Math.max(cur.width, cur.height) > 2) {
      const s = canvas(Math.max(1, cur.width >> 1), Math.max(1, cur.height >> 1));
      const sg = s.getContext('2d');
      sg.drawImage(cur, 0, 0, s.width, s.height);
      steps.push(s); cur = s;
    }
    b.imageSmoothingQuality = 'high';
    for (const s of steps.reverse()) for (let i = 0; i < 3; i++) b.drawImage(s, 0, 0, w, h);
    b.drawImage(hole, 0, 0);
    return { man, back, top: m.top };
  }
  window.Depth = { mask, split };
})();
