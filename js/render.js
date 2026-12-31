/* 화면 그리기: 같은 시각을 넣으면 항상 같은 그림이 나온다 */
(function () {
  'use strict';
  const FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
  const FADE = 1;
  const ease = x => x * x * (3 - 2 * x);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const measurer = document.createElement('canvas').getContext('2d');

  function parsePrompt(text) {
    const o = {};
    let rest = ' ' + text + ' ';
    const take = (re, fn) => { rest = rest.replace(re, (...m) => { fn(m); return ' '; }); };
    take(/사진\s*(?:한\s*장)?\s*(?:당|마다)?\s*(\d+(?:\.\d+)?)\s*초(?:씩)?/g, m => { o.sec = clamp(+m[1], 2, 20); });
    take(/고정\s*(?:문구|글|자막)?\s*(?:은|는|을|를)?\s*(위|아래|가운데|중앙)(?:쪽)?(?:에|으로|로)?/g, m => { o.fixedPos = m[1] === '위' ? 'top' : m[1] === '아래' ? 'low' : 'mid'; });
    take(/(?:자막|글씨|글자|문구)\s*(?:은|는|을|를|이|가)?\s*(?:더|좀|조금)?\s*(?:크게|큰)/g, () => { o.size = 1.35; });
    take(/(?:자막|글씨|글자|문구)\s*(?:은|는|을|를|이|가)?\s*(?:더|좀|조금)?\s*(?:작게|작은)/g, () => { o.size = 0.78; });
    take(/입체\s*(?:효과)?\s*(?:는|은|를)?\s*(?:없이|빼고|빼|말고|끄고|꺼)(?:\s*(?:줘|주세요))?/g, () => { o.depth = false; });
    take(/입체(?:\s*효과)?(?:적으로|로|감\s*있게|감)?(?:\s*(?:넣어)?\s*(?:줘|주세요))?/g, () => { o.depth = true; });
    take(/(?:움직임|움직이지)\s*(?:없이|없게|않게|말고)/g, () => { o.still = true; });
    take(/한\s*(?:문장|줄)씩/g, () => { o.flow = 'line'; });
    take(/옆으로(?:\s*흐르게)?/g, () => { o.flow = 'ticker'; });
    take(/천천히|느리게|느긋하게|잔잔하게/g, () => { o.speed = 0.7; });
    take(/빠르게|빨리|신나게|경쾌하게/g, () => { o.speed = 1.4; });
    take(/세로(?:\s*(?:화면|영상))?(?:으로|로)?/g, () => { o.ratio = 'v'; });
    take(/가로(?:\s*(?:화면|영상))?(?:으로|로)?/g, () => { o.ratio = 'h'; });
    take(/흑백(?:으로)?/g, () => { o.filter = 'gray'; });
    take(/따뜻하게|따뜻한\s*(?:느낌|색감)?(?:으로)?/g, () => { o.filter = 'warm'; });
    take(/(풍선|꽃가루|하트|불꽃)(?:놀이)?\s*(?:을|를|이|가|도)?\s*(?:효과|날려|날리|띄워|띄우|뿌려|뿌리|터뜨려|터트려|넣어|나오게)[가-힣]*(?:\s*(?:넣어\s*)?(?:줘|주세요))?/g,
      m => { o.effect = { 풍선: 'balloon', 꽃가루: 'confetti', 하트: 'heart', 불꽃: 'firework' }[m[1]]; });
    const unknown = rest.split(/[,.\n·/]+|\s{2,}/)
      .map(s => s.replace(/(^|\s)(?:해\s*줘|해\s*주세요|하게|그리고|만들어\s*줘|만들어\s*주세요|부탁해|부탁합니다|좀|영상|으로|로)(?=\s|$)/g, ' ').trim())
      .filter(Boolean);
    return { o, unknown };
  }

  const small = document.createElement('canvas');
  /* 사진이나 동영상 한 장면을 화면 크기에 맞춘다. 비율이 많이 다르면 흐린 배경 위에 전체를 보여 준다. */
  function compose(src, sw, sh, W, H, filter, c) {
    c = c || document.createElement('canvas');
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    const put = scale => {
      const w = sw * scale, h = sh * scale;
      g.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
    };
    const cover = Math.max(W / sw, H / sh), fit = Math.min(W / sw, H / sh);
    if (cover / fit > 1.45) {
      /* 아주 작게 줄였다가 키우면 빠르게 흐려진다 */
      small.width = Math.round(W / 60); small.height = Math.round(H / 60);
      const q = small.getContext('2d'), k = cover / 60;
      q.drawImage(src, (small.width - sw * k) / 2, (small.height - sh * k) / 2, sw * k, sh * k);
      g.imageSmoothingQuality = 'high';
      g.drawImage(small, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
      g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, 0, W, H);
      put(fit);
    } else put(cover);
    /* 색감은 겹쳐 칠하기로 바꾼다(아이폰 사파리에서도 된다) */
    if (filter) {
      g.globalCompositeOperation = filter === 'gray' ? 'saturation' : 'soft-light';
      g.fillStyle = filter === 'gray' ? '#808080' : 'rgba(255,150,40,.55)';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    }
    return c;
  }

  /* 오려 낸 사람을 배경과 같은 자리에 놓는다. 투명한 곳은 그대로 둔다 */
  function composeMan(src, top, W, H, filter) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), sw = src.width, sh = src.height;
    c.width = W; c.height = H;
    const cover = Math.max(W / sw, H / sh), fit = Math.min(W / sw, H / sh), k = cover / fit > 1.45 ? fit : cover;
    const w = sw * k, h = sh * k, x = (W - w) / 2, y = (H - h) / 2;
    g.drawImage(src, x, y, w, h);
    if (filter) {
      const t = document.createElement('canvas'), q = t.getContext('2d');
      t.width = W; t.height = H;
      q.drawImage(c, 0, 0);
      q.globalCompositeOperation = filter === 'gray' ? 'saturation' : 'soft-light';
      q.fillStyle = filter === 'gray' ? '#808080' : 'rgba(255,150,40,.55)';
      q.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(t, 0, 0);
    }
    return { img: c, top: y + top * h, box: [Math.max(0, x), Math.max(0, y), Math.min(W, w), Math.min(H, h)] };
  }

  function wrap(g, text, max) {
    const lines = [];
    let cur = '';
    for (const word of text.split(/\s+/)) {
      const next = cur ? cur + ' ' + word : word;
      if (g.measureText(next).width <= max) { cur = next; continue; }
      if (cur) lines.push(cur);
      cur = '';
      for (const ch of word) {
        if (cur && g.measureText(cur + ch).width > max) { lines.push(cur); cur = ''; }
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /* 사진 없이 문구만 있을 때: 문구의 뜻에 맞춰 배경색과 효과를 고른다 */
  const THEMES = [
    [/생일|생신|첫돌|돌잔치|환갑|칠순|팔순|구순/, 'balloon', ['#a8283f', '#ef8f45']],
    [/결혼|웨딩|사랑|기념일|약혼/, 'heart', ['#8a3f55', '#e2a58f']],
    [/새해|신년|합격|승진|졸업|입학|개업|우승|취업/, 'firework', ['#0b1838', '#2a5596']],
    [/./, 'confetti', ['#0a4a45', '#279274']]
  ];

  function plan(s) {
    if (s.textOnly) {
      const theme = THEMES.find(x => x[0].test(s.script + s.fixed + ' '));
      s = Object.assign({}, s, { effect: s.effect || theme[1], colors: s.filter === 'gray' ? ['#222', '#888'] : theme[2] });
      /* 고정 문구가 없으면 문구를 화면 가운데에 크게, 있으면 고정 문구를 가운데에 둔다 */
      if (s.script.trim() && !s.fixed) { s.big = true; s.flow = 'line'; }
      else if (s.fixedPos === 'top') s.fixedPos = 'mid';
    }
    const W = s.ratio === 'v' ? 1080 : 1920, H = s.ratio === 'v' ? 1920 : 1080;
    const size = Math.round((s.big ? 112 : 58) * s.size), per = s.big ? 3 : 2;
    const lines = s.script.split(/\n+/).map(x => x.trim()).filter(Boolean);
    const p = Object.assign({}, s, { W, H, size, lines });
    const g = measurer;
    g.font = '700 ' + size + 'px ' + FONT;
    /* 음성이 있으면 문장마다 읽는 시간(초). 아직 만들기 전이면 글자 수로 어림한다 */
    const say = s.voice === 'none' ? null : lines.map(x => s.voiceTime(x));
    let need = 0;
    if (s.flow === 'ticker' && lines.length) {
      p.tick = lines.join('        ');
      p.tickW = g.measureText(p.tick).width;
      p.pps = 230 * s.speed * Math.sqrt(s.size);
      if (say) {
        /* 문장이 화면 가운데를 지날 때 그 문장을 읽도록 흐르는 속도를 맞춘다 */
        let x = 0;
        const gap = g.measureText('        ').width;
        p.mid = lines.map(l => { const w = g.measureText(l).width, c = x + w / 2; x += w + gap; return c; });
        for (let i = 1; i < lines.length; i++) p.pps = Math.min(p.pps, (p.mid[i] - p.mid[i - 1]) / ((say[i] + say[i - 1]) / 2 + 0.4));
        p.pps = Math.min(p.pps, (W / 2 + p.mid[0]) / (say[0] / 2 + 0.5), (W / 2 + p.tickW - p.mid[lines.length - 1]) / (say[lines.length - 1] / 2 + 0.5));
      }
      need = (W + p.tickW) / p.pps + 0.6;
    } else {
      p.cues = [];
      lines.forEach((line, n) => {
        const rows = wrap(g, line, W * 0.86), chars = rows.join('').length;
        if (say) need += n ? 0.15 : 0.5;
        for (let i = 0; i < rows.length; i += per) {
          const part = rows.slice(i, i + per);
          const d = say ? Math.max(say[n] + 0.5, 1.5) * part.join('').length / chars : Math.max(2.4, part.join('').length / 6 + 1) / s.speed;
          p.cues.push({ rows: part, at: need, d, line: i ? -1 : n });
          need += d;
        }
      });
      if (say) need += 0.8;
    }
    /* s.items: 사진은 0, 동영상은 길이(초). 동영상은 제 길이대로 보여 준다 */
    const base = s.sec / s.speed;
    let items = s.items;
    if (s.textOnly) {
      if (p.tick && !say && need > 15) { const f = Math.min(1.8, need / 15); p.pps *= f; need /= f; }
      items = [Math.max(need, clamp(12 / s.speed, 10, 15))];
    }
    const films = items.reduce((a, b) => a + b, 0), stills = items.filter(d => !d).length;
    /* 문구가 길면 사진 시간을 늘리되, 1.6배로도 모자라면 처음부터 다시 보여 준다 */
    /* 동영상이 있으면 길이를 늘리지 않고 자막을 거기에 맞춘다. 옆으로 흐르기엔 너무 빠르면 한 문장씩으로 바꾼다 */
    const room = films + stills * base * 1.6;
    if (s.fit && need > room) {
      const f = need / room;
      if (p.tick && (say || f > 1.8)) return plan(Object.assign({}, s, { flow: 'line', switched: true }));
      if (say) p.voiceCut = true;
      else if (p.tick) p.pps *= f; else p.cues.forEach(c => { c.at /= f; c.d /= f; });
      p.rush = !say && f > 1.8;
      need = room;
    }
    const k = stills ? clamp((need - films) / (stills * base), 1, 1.6) : 1;
    p.slots = []; p.total = 0;
    do {
      items.forEach((d, i) => {
        if (p.total >= need && p.slots.length >= items.length) return;
        const len = d || base * k;
        p.slots.push({ item: i, at: p.total, d: len }); p.total += len;
      });
    } while (p.total < need - 0.01);
    if (p.cues && need && !p.voiceCut) { const k = p.total / need; p.cues.forEach(c => { c.at *= k; c.d *= k; }); }
    /* 각 문장의 음성이 시작되는 때 */
    if (say) p.says = lines.map((l, i) => ({ line: l, d: say[i], at: p.tick ? (W / 2 + p.mid[i]) / p.pps - say[i] / 2 : p.cues.find(c => c.line === i).at + 0.2 }));
    return p;
  }

  function slotAt(p, t) {
    let i = p.slots.length - 1;
    while (i > 0 && p.slots[i].at > t) i--;
    return i;
  }
  /* 지금 화면에 보이는 칸: 장면이 바뀌는 동안에는 앞 칸도 함께 보인다 */
  function visible(p, t) {
    const i = slotAt(p, t), s = p.slots[i];
    const mix = i > 0 && p.slots[i - 1].item !== s.item && t - s.at < FADE;
    return mix ? [i - 1, i] : [i];
  }

  const spareCanvas = document.createElement('canvas');
  function spare(W, H) {
    if (spareCanvas.width !== W || spareCanvas.height !== H) { spareCanvas.width = W; spareCanvas.height = H; }
    return spareCanvas.getContext('2d');
  }

  function drawPhoto(g, p, media, i, t, alpha) {
    const s = p.slots[i], m0 = media[s.item], img = m0.image(), span = s.d + FADE;
    const x = clamp((t - s.at) / span, 0, 1);
    let z = 1, dx = 0, dy = 0;
    if (!p.still && !m0.steady) {
      const m = i % 4;
      z = m === 0 ? 1.03 + 0.14 * x : m === 1 ? 1.17 - 0.14 * x : 1.14;
      if (m0.man) z = 1 + (z - 1) * 0.6;
      const room = (z - 1) / 2 * 0.9;
      if (m === 2) dx = (1 - 2 * x) * room * p.W;
      if (m === 3) dx = (2 * x - 1) * room * p.W;
      if (m < 2) dy = (m ? 1 : -1) * (x - 0.5) * (z - 1) * 0.2 * p.H;
    }
    const X = (p.W - p.W * z) / 2 + dx, Y = (p.H - p.H * z) * (m0.man ? 0.12 : 0.3) + dy;   // 머리가 잘리지 않게 위쪽을 덜 자른다
    if (!m0.man || p.still) {
      g.globalAlpha = alpha;
      g.drawImage(img, X, Y, p.W * z, p.H * z);
      if (m0.man) g.drawImage(m0.man.img, X, Y, p.W * z, p.H * z);
      g.globalAlpha = 1;
      return;
    }
    /* 입체 효과: 사람은 배경보다 앞으로 다가오면서 옆으로 살짝 더 움직인다. 발밑(아래쪽)은 맞춰 둔다 */
    const layer = alpha < 1 ? spare(p.W, p.H) : g, b = m0.man.box, side = i % 2 ? 1 : -1;
    const foot = b[1] + b[3], limit = (foot - p.H * 0.02) / Math.max(1, foot - m0.man.top);
    const near = 1 + clamp(limit - 1, 0, 0.08) * (0.15 + 0.85 * x), shift = side * (x - 0.5) * 0.045 * p.W;
    layer.drawImage(img, X, Y, p.W * z, p.H * z);
    layer.save();
    layer.translate(X, Y); layer.scale(z, z);
    layer.beginPath(); layer.rect(b[0], b[1], b[2], b[3]); layer.clip();
    layer.translate(p.W / 2 + shift, b[1] + b[3]); layer.scale(near, near); layer.translate(-p.W / 2, -b[1] - b[3]);
    layer.drawImage(m0.man.img, 0, 0);
    layer.restore();
    if (layer !== g) { g.globalAlpha = alpha; g.drawImage(layer.canvas, 0, 0); g.globalAlpha = 1; }
  }

  const rnd = n => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
  const tint = (p, i) => (p.filter === 'gray' ? ['#fff', '#ccc', '#999', '#e5e5e5', '#b5b5b5'] : ['#ffd34d', '#ff6b6b', '#4fc3f7', '#ffffff', '#8bd46e'])[i % 5];

  function backdrop(g, p, t) {
    const { W, H } = p, a = 0.6 + t * 0.12, r = Math.hypot(W, H) / 2;
    const gr = g.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
    gr.addColorStop(0, p.colors[0]); gr.addColorStop(1, p.colors[1]);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.07)';
    for (let i = 0; i < 14; i++) {
      const rr = 40 + rnd(i) * 130, y = H + rr - (((rnd(i + 30) + t * (0.02 + rnd(i + 60) * 0.03)) % 1) * (H + 2 * rr));
      g.beginPath(); g.arc(rnd(i + 90) * W + Math.sin(t * 0.5 + i) * 40, y, rr, 0, 7); g.fill();
    }
  }

  function heart(g, x, y, s) {
    g.beginPath(); g.moveTo(x, y + s);
    g.bezierCurveTo(x - s * 1.7, y - s * 0.1, x - s * 0.8, y - s * 1.2, x, y - s * 0.4);
    g.bezierCurveTo(x + s * 0.8, y - s * 1.2, x + s * 1.7, y - s * 0.1, x, y + s);
    g.fill();
  }

  function effects(g, p, t) {
    const { W, H } = p;
    if (p.effect === 'firework') {
      for (let i = 0; i < 4; i++) {
        const u = t / 2.2 + i * 0.27, k = Math.floor(u), x = u - k, id = k * 7 + i * 31;
        const cx = W * (0.12 + rnd(id) * 0.76), cy = H * (0.1 + rnd(id + 3) * 0.45), R = (0.14 + rnd(id + 5) * 0.12) * Math.max(W, H) * (1 - Math.pow(1 - x, 3));
        g.globalAlpha = Math.pow(1 - x, 1.3); g.fillStyle = tint(p, id);
        for (let j = 0; j < 44; j++) {
          const q = R * (j % 2 ? 1 : 0.62), th = j / 44 * Math.PI * 2;
          g.beginPath(); g.arc(cx + Math.cos(th) * q, cy + Math.sin(th) * q + x * x * 70, 7 * (1 - x * 0.6), 0, 7); g.fill();
        }
      }
    } else {
      const n = p.effect === 'confetti' ? 90 : 16;
      for (let i = 0; i < n; i++) {
        const v = 0.08 + rnd(i + 20) * 0.08, f = (rnd(i) + t * v) % 1, x0 = rnd(i + 40) * W + Math.sin(t * 1.1 + i * 2) * 35;
        g.fillStyle = p.effect === 'heart' && p.filter !== 'gray' ? ['#ff8fa3', '#ffd1d9', '#ff5c7a'][i % 3] : tint(p, i);
        g.globalAlpha = 0.85;
        if (p.effect === 'confetti') {
          g.save(); g.translate(x0, f * (H + 60) - 30); g.rotate(t * 2 + i); g.scale(1, Math.cos(t * 4 + i)); g.fillRect(-11, -7, 22, 14); g.restore();
        } else {
          const s = 34 + rnd(i + 70) * 34, y = H + s * 3 - f * (H + s * 6);
          if (p.effect === 'heart') heart(g, x0, y, s * 0.8);
          else {
            g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2;
            g.beginPath(); g.moveTo(x0, y + s * 1.2); g.quadraticCurveTo(x0 + Math.sin(t * 2 + i) * 14, y + s * 2, x0, y + s * 2.8); g.stroke();
            g.beginPath(); g.ellipse(x0, y, s, s * 1.22, 0, 0, 7); g.fill();
            g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(x0 - s * 0.35, y - s * 0.45, s * 0.16, s * 0.28, 0.5, 0, 7); g.fill();
          }
        }
      }
    }
    g.globalAlpha = 1;
  }

  function text(g, str, x, y, size) {
    g.lineJoin = 'round';
    g.lineWidth = size * 0.14;
    g.strokeStyle = 'rgba(0,0,0,.65)';
    g.strokeText(str, x, y);
    g.fillStyle = '#fff';
    g.fillText(str, x, y);
  }

  function draw(g, p, media, t) {
    const { W, H, size } = p;
    g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
    if (media.length) {
      const v = visible(p, t);
      drawPhoto(g, p, media, v[0], t, 1);
      if (v[1] !== undefined) drawPhoto(g, p, media, v[1], t, ease((t - p.slots[v[1]].at) / FADE));
    }
    else if (p.textOnly) backdrop(g, p, t);
    if (p.effect) effects(g, p, t);
    g.textBaseline = 'middle';
    const base = p.ratio === 'v' ? H * 0.86 : H * 0.9;
    g.font = '700 ' + size + 'px ' + FONT;
    if (p.tick) {
      g.fillStyle = 'rgba(0,0,0,.42)';
      g.fillRect(0, base - size, W, size * 2);
      g.textAlign = 'left';
      text(g, p.tick, W - t * p.pps, base, size);
    } else if (p.cues) {
      const c = p.cues.find(c => t >= c.at && t < c.at + c.d);
      if (c) {
        const u = t - c.at, a = clamp(Math.min(u, c.d - u) / 0.4, 0, 1);
        g.globalAlpha = a;
        g.textAlign = 'center';
        const lift = (1 - ease(clamp(u / 0.6, 0, 1))) * size * 0.6;
        if (p.big) {
          const z = 0.86 + 0.14 * ease(clamp(u / 0.5, 0, 1)) + 0.03 * u / c.d;
          g.save(); g.translate(W / 2, H / 2); g.scale(z, z);
          c.rows.forEach((r, k) => text(g, r, 0, (k - (c.rows.length - 1) / 2) * size * 1.35, size));
          g.restore();
        } else c.rows.forEach((r, k) => text(g, r, W / 2, base + lift + (k - c.rows.length + 1) * size * 1.35, size));
        g.globalAlpha = 1;
      }
    }
    if (p.fixed) {
      const fs = Math.round((p.textOnly ? 112 : 76) * p.size / (p.big ? 112 : 58));
      g.font = '700 ' + fs + 'px ' + FONT;
      g.textAlign = 'center';
      const rows = wrap(g, p.fixed, W * 0.86);
      const h = rows.length * fs * 1.35;
      const top = p.fixedPos === 'mid' ? (H - h) / 2 : p.fixedPos === 'low' ? base - size * 2.9 - h : H * 0.06;
      rows.forEach((r, k) => text(g, r, W / 2, top + (k + 0.5) * fs * 1.35, fs));
    }
    /* 음성 모델의 사용 조건: AI가 만든 음성임을 알려야 한다 */
    if (p.says && p.says.length) {
      g.font = '400 24px ' + FONT; g.textAlign = 'right';
      g.globalAlpha = 0.75; text(g, 'AI 음성', W - 28, 30, 24); g.globalAlpha = 1;
    }
    /* 시작과 끝은 부드럽게 */
    const edge = Math.min(t / 0.6, (p.total - t) / 0.8);
    if (edge < 1) { g.fillStyle = 'rgba(0,0,0,' + (1 - clamp(edge, 0, 1)) + ')'; g.fillRect(0, 0, W, H); }
  }

  window.Render = { parsePrompt, compose, composeMan, plan, draw, visible };
})();
