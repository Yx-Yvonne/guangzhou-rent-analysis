/* ==========================================================================
   echarts-loader.js —— 图表库加载器
   顺序尝试：本地 vendor → 公共 CDN。全部失败时由 app.js 显示提示条，
   页面其余部分（指标、筛选）依然可用。
   想把网页做成完全离线：运行 `python scripts/fetch_vendor.py`，
   把 echarts.min.js 放到 assets/vendor/ 即可。
   ========================================================================== */
(function (global) {
  "use strict";

  var SOURCES = [
    "assets/vendor/echarts.min.js",
    "https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js",
    "https://unpkg.com/echarts@5.5.1/dist/echarts.min.js",
    "https://cdnjs.cloudflare.com/ajax/libs/echarts/5.5.1/echarts.min.js"
  ];

  var TIMEOUT_MS = 8000;
  var pending = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      var settled = false;

      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        script.remove();
        reject(new Error("加载超时：" + src));
      }, TIMEOUT_MS);

      script.src = src;
      script.async = true;
      script.onload = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (global.echarts) resolve(global.echarts);
        else reject(new Error("脚本已加载但没有 echarts 全局变量：" + src));
      };
      script.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.remove();
        reject(new Error("加载失败：" + src));
      };
      document.head.appendChild(script);
    });
  }

  function loadFrom(index) {
    if (index >= SOURCES.length) {
      return Promise.reject(new Error("所有 ECharts 来源都不可用"));
    }
    return loadScript(SOURCES[index]).catch(function (error) {
      console.warn("[rent-dashboard]", error.message);
      return loadFrom(index + 1);
    });
  }

  global.loadECharts = function () {
    if (global.echarts) return Promise.resolve(global.echarts);
    if (!pending) {
      pending = loadFrom(0).then(function (echarts) {
        return echarts;
      });
    }
    return pending;
  };
})(window);
