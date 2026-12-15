(function (global) {
  'use strict';

  // ISO/IEC 15417 Code-128 bar/space module widths (values 0..105 sum to 11; 106 stop sums to 13).
  var PATTERNS = [
    [2,1,2,2,2,2],[2,2,2,1,2,2],[2,2,2,2,2,1],[1,2,1,2,2,3],[1,2,1,3,2,2],[1,3,1,2,2,2],[1,2,2,2,1,3],[1,2,2,3,1,2],[1,3,2,2,1,2],[2,2,1,2,1,3],
    [2,2,1,3,1,2],[2,3,1,2,1,2],[1,1,2,2,3,2],[1,2,2,1,3,2],[1,2,2,2,3,1],[1,1,3,2,2,2],[1,2,3,1,2,2],[1,2,3,2,2,1],[2,2,3,2,1,1],[2,2,1,1,3,2],
    [2,2,1,2,3,1],[2,1,3,2,1,2],[2,2,3,1,1,2],[3,1,2,1,3,1],[3,1,1,2,2,2],[3,2,1,1,2,2],[3,2,1,2,2,1],[3,1,2,2,1,2],[3,2,2,1,1,2],[3,2,2,2,1,1],
    [2,1,2,1,2,3],[2,1,2,3,2,1],[2,3,2,1,2,1],[1,1,1,3,2,3],[1,3,1,1,2,3],[1,3,1,3,2,1],[1,1,2,3,1,3],[1,3,2,1,1,3],[1,3,2,3,1,1],[2,1,1,3,1,3],
    [2,3,1,1,1,3],[2,3,1,3,1,1],[1,1,2,1,3,3],[1,1,2,3,3,1],[1,3,2,1,3,1],[1,1,3,1,2,3],[1,1,3,3,2,1],[1,3,3,1,2,1],[3,1,3,1,2,1],[2,1,1,3,3,1],
    [2,3,1,1,3,1],[2,1,3,1,1,3],[2,1,3,3,1,1],[2,1,3,1,3,1],[3,1,1,1,2,3],[3,1,1,3,2,1],[3,3,1,1,2,1],[3,1,2,1,1,3],[3,1,2,3,1,1],[3,3,2,1,1,1],
    [3,1,4,1,1,1],[2,2,1,4,1,1],[4,3,1,1,1,1],[1,1,1,2,2,4],[1,1,1,4,2,2],[1,2,1,1,2,4],[1,2,1,4,2,1],[1,4,1,1,2,2],[1,4,1,2,2,1],[1,1,2,2,1,4],
    [1,1,2,4,1,2],[1,2,2,1,1,4],[1,2,2,4,1,1],[1,4,2,1,1,2],[1,4,2,2,1,1],[2,4,1,2,1,1],[2,2,1,1,1,4],[4,1,3,1,1,1],[2,4,1,1,1,2],[1,3,4,1,1,1],
    [1,1,1,2,4,2],[1,2,1,1,4,2],[1,2,1,2,4,1],[1,1,4,2,1,2],[1,2,4,1,1,2],[1,2,4,2,1,1],[4,1,1,2,1,2],[4,2,1,1,1,2],[4,2,1,2,1,1],[2,1,2,1,4,1],
    [2,1,4,1,2,1],[4,1,2,1,2,1],[1,1,1,1,4,3],[1,1,1,3,4,1],[1,3,1,1,4,1],[1,1,4,1,1,3],[1,1,4,3,1,1],[4,1,1,1,1,3],[4,1,1,3,1,1],[1,1,3,1,4,1],
    [1,1,4,1,3,1],[3,1,1,1,4,1],[4,1,1,1,3,1],[2,1,1,4,1,2],[2,1,1,2,1,4],[2,1,1,2,3,2],[2,3,3,1,1,1,2]
  ];

  var START_B = 104;
  var START_C = 105;
  var CODE_B = 100;
  var CODE_C = 99;
  var STOP = 106;

  function isDigitsPair(str, idx) {
    return idx + 1 < str.length &&
      str.charCodeAt(idx) >= 48 && str.charCodeAt(idx) <= 57 &&
      str.charCodeAt(idx + 1) >= 48 && str.charCodeAt(idx + 1) <= 57;
  }

  function countDigitRun(str, idx) {
    var i = idx;
    while (i < str.length && str.charCodeAt(i) >= 48 && str.charCodeAt(i) <= 57) i++;
    return i - idx;
  }

  function encode(text) {
    var input = String(text || '');
    if (!input) throw new Error('Barcode text cannot be empty.');
    for (var i = 0; i < input.length; i++) {
      var cc = input.charCodeAt(i);
      if (cc < 32 || cc > 126) {
        throw new Error('Code-128B supports printable ASCII characters only.');
      }
    }

    var values = [];
    var idx = 0;
    var mode = countDigitRun(input, 0) >= 4 ? 'C' : 'B';
    values.push(mode === 'C' ? START_C : START_B);

    while (idx < input.length) {
      if (mode === 'C') {
        if (isDigitsPair(input, idx)) {
          values.push(parseInt(input.slice(idx, idx + 2), 10));
          idx += 2;
        } else {
          values.push(CODE_B);
          mode = 'B';
        }
      } else {
        if (countDigitRun(input, idx) >= 4) {
          values.push(CODE_C);
          mode = 'C';
        } else {
          values.push(input.charCodeAt(idx) - 32);
          idx += 1;
        }
      }
    }

    var checksum = values[0];
    for (var j = 1; j < values.length; j++) {
      checksum += values[j] * j;
    }
    values.push(checksum % 103);
    values.push(STOP);

    var runs = [];
    var totalModules = 0;
    for (var v = 0; v < values.length; v++) {
      var pat = PATTERNS[values[v]];
      for (var p = 0; p < pat.length; p++) {
        runs.push(pat[p]);
        totalModules += pat[p];
      }
    }

    return { text: input, values: values, runs: runs, totalModules: totalModules };
  }

  function renderToCanvas(canvas, text, opts) {
    var options = opts || {};
    var encoded = encode(text);
    var moduleWidth = Math.max(2, Math.floor(options.moduleWidth || 3));
    var quietModules = Math.max(10, Math.floor(options.quietModules || 10));
    var barHeight = Math.max(48, Math.floor(options.barHeight || 92));
    var showText = options.showText !== false;
    var padTop = Math.max(10, Math.floor(options.padTop || 14));
    var textHeight = showText ? 28 : 14;
    var totalWidth = (encoded.totalModules + quietModules * 2) * moduleWidth;
    var totalHeight = padTop + barHeight + textHeight;

    canvas.width = totalWidth;
    canvas.height = totalHeight;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, totalWidth, totalHeight);

    ctx.fillStyle = '#000000';
    var x = quietModules * moduleWidth;
    for (var i = 0; i < encoded.runs.length; i++) {
      var w = encoded.runs[i] * moduleWidth;
      if (i % 2 === 0) {
        ctx.fillRect(x, padTop, w, barHeight);
      }
      x += w;
    }

    if (showText) {
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 16px "Courier New", Courier, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(encoded.text, Math.floor(totalWidth / 2), padTop + barHeight + 16);
    }
    return encoded;
  }

  function matchSymbol(widths) {
    var sum = 0;
    for (var i = 0; i < 6; i++) sum += widths[i];
    if (sum <= 0) return -1;

    var scaled = new Array(6);
    for (var i = 0; i < 6; i++) {
      scaled[i] = (widths[i] * 11) / sum;
    }

    var bestCode = -1;
    var bestErr = Infinity;
    for (var c = 0; c <= 105; c++) {
      var pat = PATTERNS[c];
      var err = 0;
      for (var k = 0; k < 6; k++) {
        var d = scaled[k] - pat[k];
        if (Math.abs(d) > 0.72) {
          err = Infinity;
          break;
        }
        err += d * d;
      }
      if (err < bestErr) {
        bestErr = err;
        bestCode = c;
      }
    }
    return bestErr <= 1.2 ? bestCode : -1;
  }

  function decodeValues(values) {
    if (!values || values.length < 3) return '';
    var start = values[0];
    if (start !== 103 && start !== 104 && start !== 105) return '';

    var mode = start === 105 ? 'C' : (start === 103 ? 'A' : 'B');
    var shift = false;
    var out = '';

    for (var i = 1; i < values.length - 1; i++) {
      var code = values[i];
      if (code < 0 || code > 105) return '';

      if (mode === 'C') {
        if (code <= 99) {
          out += code < 10 ? '0' + code : String(code);
        } else if (code === 100) {
          mode = 'B';
        } else if (code === 101) {
          mode = 'A';
        } else if (code === 102) {
          // FNC1 ignored
        } else {
          return '';
        }
      } else {
        var activeMode = shift ? (mode === 'A' ? 'B' : 'A') : mode;
        shift = false;
        if (code <= 95) {
          if (activeMode === 'A' && code >= 64) {
            out += String.fromCharCode(code - 64);
          } else {
            out += String.fromCharCode(code + 32);
          }
        } else if (code === 98) {
          shift = true;
        } else if (code === 99) {
          mode = 'C';
        } else if (code === 100) {
          mode = 'B';
        } else if (code === 101) {
          mode = 'A';
        } else if (code === 96 || code === 97 || code === 102) {
          // Control codes ignored
        } else {
          return '';
        }
      }
    }

    var expectedCheck = values[values.length - 1];
    var sum = values[0];
    for (var idx = 1; idx < values.length - 1; idx++) {
      sum += values[idx] * idx;
    }
    if ((sum % 103) !== expectedCheck) return '';
    return out;
  }

  function decodeRunSequence(runs, isBarFlags) {
    for (var i = 0; i <= runs.length - 19; i++) {
      if (!isBarFlags[i]) continue;
      var startCand = matchSymbol(runs.slice(i, i + 6));
      if (startCand !== 103 && startCand !== 104 && startCand !== 105) continue;

      var unit = (runs[i] + runs[i + 1] + runs[i + 2] + runs[i + 3] + runs[i + 4] + runs[i + 5]) / 11;
      if (unit < 0.7) continue;
      if (i > 0 && runs[i - 1] < unit * 2.5) continue;

      var symbols = [startCand];
      var pos = i + 6;
      var stopFound = false;

      while (pos + 6 <= runs.length) {
        // Check Stop pattern (7 runs summing to 13: [2,3,3,1,1,1,2])
        if (pos + 7 <= runs.length) {
          var w7 = runs.slice(pos, pos + 7);
          var sum7 = w7[0] + w7[1] + w7[2] + w7[3] + w7[4] + w7[5] + w7[6];
          var stopPat = PATTERNS[STOP];
          var stopMatch = true;
          for (var s = 0; s < 7; s++) {
            if (Math.abs((w7[s] * 13) / sum7 - stopPat[s]) > 0.75) {
              stopMatch = false;
              break;
            }
          }
          if (stopMatch) {
            if (pos + 7 >= runs.length || runs[pos + 7] >= unit * 2.5) {
              stopFound = true;
            }
            break;
          }
        }

        var sym = matchSymbol(runs.slice(pos, pos + 6));
        if (sym < 0 || sym > 105) break;
        symbols.push(sym);
        pos += 6;
        if (symbols.length > 64) break;
      }

      if (stopFound && symbols.length >= 3) {
        var decoded = decodeValues(symbols);
        if (decoded) return decoded;
      }
    }
    return '';
  }

  function decodeRowLuminance(lums) {
    var minL = 255;
    var maxL = 0;
    for (var i = 0; i < lums.length; i++) {
      if (lums[i] < minL) minL = lums[i];
      if (lums[i] > maxL) maxL = lums[i];
    }
    if (maxL - minL < 35) return '';

    var thresh = minL + (maxL - minL) * 0.5;
    var runs = [];
    var isBar = [];
    var curBar = lums[0] < thresh;
    var count = 1;
    for (var x = 1; x < lums.length; x++) {
      var bar = lums[x] < thresh;
      if (bar === curBar) {
        count++;
      } else {
        runs.push(count);
        isBar.push(curBar);
        curBar = bar;
        count = 1;
      }
    }
    runs.push(count);
    isBar.push(curBar);

    var forward = decodeRunSequence(runs, isBar);
    if (forward) return forward;

    var revRuns = runs.slice().reverse();
    var revBar = isBar.slice().reverse();
    return decodeRunSequence(revRuns, revBar);
  }

  function decodeCanvas(canvas, optWidth, optHeight) {
    if (!canvas) return '';
    var w = optWidth || canvas.width;
    var h = optHeight || canvas.height;
    if (w < 60 || h < 10) return '';
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var data = ctx.getImageData(0, 0, w, h).data;

    var rowRatios = [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75, 0.16, 0.84];
    var lums = new Float32Array(w);
    for (var r = 0; r < rowRatios.length; r++) {
      var yMid = Math.max(1, Math.min(h - 2, Math.floor(h * rowRatios[r])));
      for (var x = 0; x < w; x++) {
        var total = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var off = ((yMid + dy) * w + x) * 4;
          total += 0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2];
        }
        lums[x] = total / 3;
      }
      var res = decodeRowLuminance(lums);
      if (res) return res;
    }
    return '';
  }

  global.MEDeLIFECode128 = {
    encode: encode,
    renderToCanvas: renderToCanvas,
    decodeCanvas: decodeCanvas,
    PATTERNS: PATTERNS
  };
})(typeof window !== 'undefined' ? window : globalThis);
