/**
 * concept-download.js - ダウンロードで「画像＋コンセプト（タイトル・文章）」を1枚のPNGにする（セット7のみ）
 * ================================================
 * ・index.tsx が window.__IMAGE_SET__.conceptDownload === true のセットだけ、app.js の後に読み込む。
 *   ほかのセット（1〜6）ではこのファイルは読み込まれず、ダウンロードは従来どおり（画像だけ保存）。
 * ・app.js は変更しない。後から読み込まれるこのファイルが downloadImage だけを包んで差し替える。
 *     ダウンロードボタンの click 処理（app.js）が downloadImage(compositeObjectUrl || generatedImageUrl) を呼ぶ。
 *     HTML の onclick="downloadImage('')" は空文字で呼ばれるので、元の関数にそのまま渡す（何もしない）。
 * ・動き
 *     コンセプト作成中（conceptState.status === 'pending'） … メッセージを出して保存しない
 *     コンセプトあり（'done'）                              … 生成画像（合成後）の下に白地の帯を足し、
 *                                                              タイトル（太字）と本文を書き込んだ1枚のPNGを保存
 *     コンセプトなし・失敗・1枚にできなかったとき         … 従来どおり画像だけを保存
 * ・文字は画像の幅に合わせた大きさ。長い文章は帯を下に伸ばす。句読点・閉じかっこが行頭に、開きかっこが行末に来ないよう折り返す。
 * ・Noto Sans JP の読み込みに失敗しても、代わりのフォントで描画する。
 */
(function () {
  'use strict';

  var W = window.__IMAGE_SET__ || {};
  if (W.conceptDownload !== true) return;
  if (typeof downloadImage !== 'function') return;

  var PENDING_MESSAGE = 'コンセプト文を作っています。少し待ってから、もう一度押してください。';
  var FILE_NAME = 'machizukuri_ai_result.png';
  var FONT_FAMILY = '"Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
  var FONT_WAIT_MS = 4000;

  // ---- 折り返し（禁則処理）----
  // 行頭に来てはいけない文字（句読点・閉じかっこ・！？・長音・繰り返し記号・小さい仮名）
  var NO_HEAD = '、。，．・：；？！）」』】〕〉》〗］｝ゝゞー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ)]}!?,.';
  // 行末に来てはいけない文字（開きかっこ）
  var NO_END = '（「『【〔〈《〖［｛([{';
  var firstChar = function (s) { return Array.from(s)[0] || ''; };
  var lastChar = function (s) { var a = Array.from(s); return a[a.length - 1] || ''; };

  // 文字列を折り返しの単位に分ける。「漢字＋（ひらがな）」のふりがなは、直前の漢字と切り離さない
  var toUnits = function (text) {
    return text.match(/[\u4e00-\u9fff\u3005\u3006\u30f5\u30f6]+[（(][\u3041-\u3096\u30fc]+[）)]|[\s\S]/gu) || [];
  };

  // measure(s) は文字列の幅を返す関数。maxWidth を超えないように行に分ける。段落（\n）は保つ
  var wrapLines = function (text, maxWidth, measure) {
    var out = [];
    String(text).split('\n').forEach(function (para) {
      if (!para) { out.push(''); return; }
      var units = toUnits(para);
      var line = [];
      var width = function (arr) { return measure(arr.join('')); };
      units.forEach(function (u) {
        if (line.length > 0 && width(line.concat([u])) > maxWidth) {
          // u が行頭に来る。禁則に当たるときは、直前の単位を次の行へ送る（追い出し）
          var head = [u];
          while (line.length > 1 && (NO_HEAD.indexOf(firstChar(head[0])) >= 0 || NO_END.indexOf(lastChar(line[line.length - 1])) >= 0)) {
            head.unshift(line.pop());
          }
          out.push(line.join(''));
          line = head;
        } else {
          line.push(u);
        }
      });
      out.push(line.join(''));
    });
    return out;
  };

  // ---- フォント ----
  // 使う文字が入っているフォントを先に読み込む。失敗・時間切れでも止めず、代わりのフォントで描く
  var waitFonts = function (text) {
    try {
      if (!document.fonts || typeof document.fonts.load !== 'function') return Promise.resolve();
      var sample = text.slice(0, 400);
      var loads = Promise.all([
        document.fonts.load('700 24px "Noto Sans JP"', sample),
        document.fonts.load('400 24px "Noto Sans JP"', sample),
      ]);
      var timeout = new Promise(function (resolve) { setTimeout(resolve, FONT_WAIT_MS); });
      return Promise.race([loads, timeout]).catch(function (e) {
        console.warn('[concept-download] フォントの読み込みに失敗。代わりのフォントで描画します:', e);
      });
    } catch (e) {
      console.warn('[concept-download] フォントの読み込みに失敗。代わりのフォントで描画します:', e);
      return Promise.resolve();
    }
  };

  // ---- 画像の読み込み ----
  var loadImageFrom = function (src, cors) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      if (cors) img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('image load failed')); };
      img.src = src;
    });
  };
  // fetch→blob で同一オリジンの objectURL にしてから読み込む（Canvas が汚染されない）。fetch が使えないときは crossOrigin で直接読む
  var loadImage = function (url) {
    return fetch(url).then(function (res) { return res.blob(); }).then(function (blob) {
      var objUrl = URL.createObjectURL(blob);
      return loadImageFrom(objUrl, false).then(function (img) {
        img.__objUrl = objUrl;
        return img;
      }, function (e) { URL.revokeObjectURL(objUrl); throw e; });
    }).catch(function (e) {
      console.warn('[concept-download] fetch での読み込みに失敗。crossOrigin で読み込みます:', e);
      return loadImageFrom(url, true);
    });
  };

  // ---- 1枚のPNGを作る ----
  var compose = function (url, title, text) {
    var all = String(title) + String(text);
    return Promise.all([loadImage(url), waitFonts(all)]).then(function (r) {
      var img = r[0];
      var iw = img.naturalWidth || img.width;
      var ih = img.naturalHeight || img.height;
      if (!iw || !ih) throw new Error('image size is 0');

      // 文字の大きさは画像の幅に合わせる
      var pad = Math.round(iw * 0.045);
      var titleSize = Math.max(18, Math.round(iw * 0.034));
      var bodySize = Math.max(14, Math.round(iw * 0.026));
      var titleLH = Math.round(titleSize * 1.45);
      var bodyLH = Math.round(bodySize * 1.75);
      var paraGap = Math.round(bodySize * 0.6);
      var titleGap = Math.round(bodySize * 0.9);
      var maxWidth = iw - pad * 2;

      var measureCanvas = document.createElement('canvas');
      var mctx = measureCanvas.getContext('2d');
      if (!mctx) throw new Error('canvas is not available');
      var titleFont = '700 ' + titleSize + 'px ' + FONT_FAMILY;
      var bodyFont = '400 ' + bodySize + 'px ' + FONT_FAMILY;
      mctx.font = titleFont;
      var titleLines = wrapLines(String(title).replace(/\s+/g, ' ').trim(), maxWidth, function (s) { return mctx.measureText(s).width; });
      mctx.font = bodyFont;
      var paragraphs = String(text).split(/\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
      var bodyBlocks = paragraphs.map(function (p) {
        return wrapLines(p, maxWidth, function (s) { return mctx.measureText(s).width; });
      });

      // 帯の高さ = 余白 + タイトル + すき間 + 本文（段落ごとのすき間つき）+ 余白
      var bodyLineCount = bodyBlocks.reduce(function (n, b) { return n + b.length; }, 0);
      var bandH = pad + titleLines.length * titleLH + titleGap + bodyLineCount * bodyLH + Math.max(0, bodyBlocks.length - 1) * paraGap + pad;

      var canvas = document.createElement('canvas');
      canvas.width = iw;
      canvas.height = ih + bandH;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas is not available');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, iw, ih);

      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      var y = ih + pad;
      ctx.font = titleFont;
      ctx.fillStyle = '#1f2937';
      titleLines.forEach(function (l) {
        ctx.fillText(l, pad, y + Math.round((titleLH - titleSize) / 2));
        y += titleLH;
      });
      y += titleGap;
      ctx.font = bodyFont;
      ctx.fillStyle = '#374151';
      bodyBlocks.forEach(function (block, bi) {
        if (bi > 0) y += paraGap;
        block.forEach(function (l) {
          ctx.fillText(l, pad, y + Math.round((bodyLH - bodySize) / 2));
          y += bodyLH;
        });
      });

      if (img.__objUrl) URL.revokeObjectURL(img.__objUrl);
      return new Promise(function (resolve, reject) {
        try {
          // Canvas が汚染されている（CORS）と、ここで例外または null になる → 呼び出し側で画像だけ保存に戻す
          canvas.toBlob(function (blob) {
            if (blob) resolve(blob); else reject(new Error('toBlob returned null'));
          }, 'image/png');
        } catch (e) {
          reject(e);
        }
      });
    });
  };

  var saveBlob = function (blob) {
    var blobUrl = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = blobUrl;
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 1000);
  };

  // ---- downloadImage の差し替え ----
  var _downloadImage = downloadImage;
  var busy = false;
  downloadImage = function (url) {
    // 空文字（HTML の onclick="downloadImage('')"）は元の関数に任せる（何もしない）
    if (!url) return _downloadImage(url);
    var cs = (typeof conceptState !== 'undefined') ? conceptState : null;
    if (cs && cs.status === 'pending') {
      addMessage(PENDING_MESSAGE, false);
      return Promise.resolve();
    }
    var hasConcept = !!(cs && cs.status === 'done' && typeof cs.title === 'string' && typeof cs.text === 'string' && cs.title && cs.text);
    if (!hasConcept) return _downloadImage(url);
    if (busy) return Promise.resolve();
    busy = true;
    addMessage('📥 ダウンロードを準備中...', false);
    return compose(url, cs.title, cs.text).then(function (blob) {
      saveBlob(blob);
      addMessage('✅ ダウンロードが開始されました！', false);
    }).catch(function (e) {
      // 1枚にできなかったときは、従来どおり画像だけを保存する
      console.warn('[concept-download] 1枚のPNGにできなかったため、画像だけを保存します:', e);
      return _downloadImage(url);
    }).then(function () { busy = false; }, function () { busy = false; });
  };

  // 動作確認用（画面には影響しない）
  window.__CONCEPT_DOWNLOAD_API__ = { wrapLines: wrapLines, toUnits: toUnits, compose: compose };
})();
