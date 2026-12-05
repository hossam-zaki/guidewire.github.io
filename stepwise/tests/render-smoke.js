/* Open tests/render-smoke.html through devserver.py. These checks exercise
   actual framebuffer output, not just successful JavaScript compilation. */
(async function () {
  'use strict';
  var output = document.getElementById('results'), lines = [];
  function check(ok, text) {
    if (!ok) throw new Error(text);
    lines.push('PASS ' + text);
    output.textContent = lines.join('\n');
  }
  try {
    var canvas = document.getElementById('gpu');
    var renderer = UAEGL.create(canvas);
    check(!!renderer, 'WebGL renderer created');
    var gl = renderer.renderer.getContext();
    var state = { run:'pelvic', lao:0, cra:0, bone:true, uterus:true,
      blush:true, collaterals:true, color:false, labels:false };
    function pixels() {
      renderer.draw(state);
      check(gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE, 'display framebuffer complete');
      var data = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error');
      return data;
    }
    var first = pixels(), second = pixels();
    check(first.every(function (v, i) { return v === second[i]; }), 'still image is stable across redraws');
    for (var run of Object.keys(UAEModel.RUNS)) {
      state.run = run;
      for (var angle of [0, -30, 90]) {
        state.lao = angle;
        var data = pixels(), low = 255, high = 0;
        for (var i = 0; i < data.length; i += 4) { low = Math.min(low, data[i]); high = Math.max(high, data[i]); }
        check(high - low > 20 && high > 100 && low > 0, run + ' at ' + angle + '° has nonblank, unclipped contrast');
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
    }
    state.run = 'l_ua'; state.lao = -30;
    state.blush = false; renderer.draw(state);
    check(UAEModel.VESSELS.filter(function (v) { return v.fibroid; }).every(function (v) {
      return !renderer.vessels[v.id].visible;
    }), 'Fibroids toggle hides both blush and perifibroid vessels');
    state.blush = true; state.color = true; pixels();
    check(true, 'colour overlay renders without GPU errors');
    state.color = false;
    renderer.targetType = THREE.HalfFloatType;
    renderer.rt.w = 0;
    var half = pixels();
    check(half.some(function (v, i) { return i % 4 === 0 && v < 130; }), 'half-float compatibility path preserves vessels');
    var fallback = document.getElementById('fallback');
    var result = UAERender.draw(fallback, state);
    check(result.hits.length > 0, 'Canvas fallback renders selectable vessels');
    var im = fallback.getContext('2d').getImageData(0, 0, fallback.width, fallback.height).data;
    check(im.some(function (v, i) { return i % 4 === 0 && v < 130; }), 'Canvas fallback has vessel contrast');
    output.textContent = 'ALL CHECKS PASSED\n' + lines.join('\n');
  } catch (error) {
    output.textContent = 'FAILED: ' + error.message + '\n' + lines.join('\n');
    console.error(error);
  }
})();
