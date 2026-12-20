/* ==========================================================================
   app.js —— 启动与交互
   负责：读取筛选条件 → 调 RentStore 算聚合 → 把 option 交给 ECharts → 渲染指标卡。
   页面结构（HTML）、样式（CSS）、数据（store）、图形（charts）都在别的文件里，
   这里只做"串起来"这件事。
   ========================================================================== */
(function (global) {
  "use strict";

  var fmt = global.RentCharts.formatters;
  var doc = document;

  /* 图表容器 id 与对应的配置构造函数 */
  var CHART_DEFS = [
    { id: "chart-district", build: "district" },
    { id: "chart-unitprice", build: "unitPrice" },
    { id: "chart-rooms", build: "rooms" },
    { id: "chart-rent", build: "rent" },
    { id: "chart-orientation", build: "orientation" },
    { id: "chart-scatter", build: "scatter" },
    { id: "chart-type", build: "type" },
    { id: "chart-plate", build: "plate" },
    { id: "chart-metro", build: "metro" }
  ];

  var instances = {};
  var chartsReady = false;
  var renderQueued = false;

  /* 筛选状态：只在这里维护，所有渲染都由它推导 */
  var state = {
    district: "全部",
    rentType: "全部",
    rooms: "全部",
    minRent: null,
    maxRent: null,
    nearMetroOnly: false,
    preset: global.RentStore.defaultPreset || "balanced",
    sort: global.RentStore.defaultSort || "match"
  };

  /*: 推荐列表每页显示多少张卡片（"全部结果"靠翻页看完，不一次性渲染上万张卡） */
  var RECOMMEND_PAGE_SIZE = 24;
  var PAGE_SIZE_OPTIONS = [24, 48, 96];

  function $(selector) {
    return doc.querySelector(selector);
  }

  /* ====================================================================== */
  /* 静态内容：页头、筛选控件                                                */
  /* ====================================================================== */
  function renderHeader() {
    var meta = global.RentData.meta;
    var count = fmt.fmtNum(meta.count);
    $("#header-sub").textContent =
      "共 " + count + " 套房源 · 覆盖广州 " + global.RentData.dicts.district.length + " 个行政区 · 数据生成于 " + meta.generatedAt;
    $("#footer-meta").textContent =
      "数据生成时间：" + meta.generatedAt +
      " · 记录数：" + count +
      " · 原始抓取 " + fmt.fmtNum(meta.sourceRows) + " 行" +
      " · 中位月租 " + fmt.fmtNum(meta.rentStats.median) + " 元";
  }

  function buildDistrictChips() {
    var container = $("#district-chips");
    var districts = ["全部"].concat(global.RentData.dicts.district);
    container.innerHTML = "";
    districts.forEach(function (name) {
      var button = doc.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = name;
      button.dataset.district = name;
      button.setAttribute("aria-pressed", String(name === state.district));
      button.addEventListener("click", function () {
        state.district = name;
        container.querySelectorAll(".chip").forEach(function (chip) {
          chip.setAttribute("aria-pressed", String(chip.dataset.district === name));
        });
        scheduleRender();
      });
      container.appendChild(button);
    });
  }

  function buildSelects() {
    var typeSelect = $("#filter-type");
    var roomsSelect = $("#filter-rooms");

    typeSelect.appendChild(option("全部", "全部"));
    global.RentData.dicts.rentType
      .filter(function (name) { return name !== "未知"; })
      .forEach(function (name) { typeSelect.appendChild(option(name, name)); });

    roomsSelect.appendChild(option("全部", "全部"));
    [1, 2, 3, 4].forEach(function (value) {
      roomsSelect.appendChild(option(value + " 室", String(value)));
    });
    roomsSelect.appendChild(option("5 室及以上", "5+"));

    typeSelect.addEventListener("change", function () {
      state.rentType = typeSelect.value;
      scheduleRender();
    });
    roomsSelect.addEventListener("change", function () {
      state.rooms = roomsSelect.value;
      scheduleRender();
    });
  }

  function option(label, value) {
    var element = doc.createElement("option");
    element.textContent = label;
    element.value = value;
    return element;
  }

  function bindPriceAndSwitch() {
    var minInput = $("#filter-rent-min");
    var maxInput = $("#filter-rent-max");

    function parseLimit(input) {
      var text = String(input.value || "").trim();
      if (text === "") return null;
      var value = Number(text);
      return isNaN(value) || value < 0 ? null : value;
    }

    function sync() {
      var min = parseLimit(minInput);
      var max = parseLimit(maxInput);
      /* 下限填得比上限大时自动对调，避免"明明有房却显示 0 套" */
      if (min !== null && max !== null && min > max) {
        var tmp = min;
        min = max;
        max = tmp;
      }
      state.minRent = min;
      state.maxRent = max;
    }

    minInput.addEventListener("input", function () {
      sync();
      scheduleRender();
    });
    maxInput.addEventListener("input", function () {
      sync();
      scheduleRender();
    });
    sync();

    var metro = $("#filter-metro");
    metro.addEventListener("change", function () {
      state.nearMetroOnly = metro.checked;
      scheduleRender();
    });

    $("#reset-filters").addEventListener("click", function () {
      state.district = "全部";
      state.rentType = "全部";
      state.rooms = "全部";
      state.minRent = null;
      state.maxRent = null;
      state.nearMetroOnly = false;

      doc.querySelectorAll("#district-chips .chip").forEach(function (chip) {
        chip.setAttribute("aria-pressed", String(chip.dataset.district === "全部"));
      });
      $("#filter-type").value = "全部";
      $("#filter-rooms").value = "全部";
      minInput.value = "";
      maxInput.value = "";
      metro.checked = false;
      sync();
      scheduleRender();
    });
  }

  function bindThemeToggle() {
    var root = doc.documentElement;
    var stored = null;
    try {
      stored = global.localStorage.getItem("rent-theme");
    } catch (error) {
      /* 本地文件打开时 localStorage 可能不可用，忽略即可 */
    }
    if (stored === "dark" || stored === "light") {
      root.dataset.theme = stored;
    }

    $("#theme-toggle").addEventListener("click", function () {
      var next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try {
        global.localStorage.setItem("rent-theme", next);
      } catch (error) {
        /* 同上，忽略 */
      }
      global.RentCharts.refreshTheme();
      renderKpis(currentAggregate);
      renderCharts(currentAggregate);
    });
  }

  /* ====================================================================== */
  /* 指标卡                                                                 */
  /* ====================================================================== */
  function renderKpis(data) {
    var grid = $("#kpi-grid");
    var palette = global.RentCharts.palette();
    var totalCount = global.RentData.meta.count;
    var share = totalCount ? data.count / totalCount : 0;

    var cards = [
      {
        label: "筛选后房源",
        value: fmt.fmtNum(data.count),
        unit: "套",
        sub: "占全量 " + fmt.fmtPercent(share),
        color: palette[0]
      },
      {
        label: "平均月租",
        value: fmt.fmtNum(data.kpi.avgRent),
        unit: "元/月",
        sub: "中位数 " + fmt.fmtNum(data.kpi.medianRent) + " 元",
        color: palette[1]
      },
      {
        label: "平均单价",
        value: fmt.fmtFixed(data.kpi.avgUnit, 1),
        unit: "元/㎡·月",
        sub: "按建筑面积折算",
        color: palette[4]
      },
      {
        label: "近地铁房源",
        value: fmt.fmtPercent(data.kpi.nearMetroShare),
        unit: "",
        sub: "步行 800 米内有地铁站",
        color: palette[2]
      }
    ];

    grid.innerHTML = cards
      .map(function (card) {
        return (
          '<div class="kpi" style="--kpi-color:' + card.color + '">' +
          '<span class="kpi__label">' + card.label + "</span>" +
          '<span class="kpi__value">' + card.value +
          (card.unit ? '<span class="kpi__unit">' + card.unit + "</span>" : "") +
          "</span>" +
          '<span class="kpi__sub">' + card.sub + "</span>" +
          "</div>"
        );
      })
      .join("");
  }

  /* ====================================================================== */
  /* 图表                                                                   */
  /* ====================================================================== */
  function initCharts() {
    if (!global.echarts) return;
    CHART_DEFS.forEach(function (def) {
      var container = doc.getElementById(def.id);
      if (!container) return;
      var instance = global.echarts.init(container, null, { renderer: "canvas" });
      instances[def.id] = instance;
    });
    chartsReady = true;
  }

  function renderCharts(data) {
    if (!chartsReady) return;
    CHART_DEFS.forEach(function (def) {
      var instance = instances[def.id];
      if (!instance) return;

      if (!data.count) {
        instance.clear();
        instance.setOption({
          title: {
            text: "当前筛选条件下没有房源",
            left: "center",
            top: "middle",
            textStyle: { color: "#94a3b8", fontSize: 13, fontWeight: "normal" }
          }
        });
        return;
      }

      var builder = global.RentCharts.build[def.build];
      var option = builder(data);
      instance.setOption(option, { notMerge: true });
    });
  }

  function resizeCharts() {
    Object.keys(instances).forEach(function (id) {
      instances[id] && instances[id].resize();
    });
  }

  /* ====================================================================== */
  /* 为你推荐                                                               */
  /* ====================================================================== */

  /** 房源标题来自网页抓取，可能带 < > & 引号，插进 HTML 前先转义 */
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function buildPresetChips() {
    var container = $("#recommend-presets");
    var presets = global.RentStore.presets;
    container.innerHTML = "";
    Object.keys(presets).forEach(function (key) {
      var button = doc.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = presets[key].label;
      button.dataset.preset = key;
      button.setAttribute("aria-pressed", String(key === state.preset));
      button.addEventListener("click", function () {
        state.preset = key;
        container.querySelectorAll(".chip").forEach(function (chip) {
          chip.setAttribute("aria-pressed", String(chip.dataset.preset === key));
        });
        scheduleRender();
      });
      container.appendChild(button);
    });
  }

  function buildSortSelect() {
    var select = $("#recommend-sort");
    var sorts = global.RentStore.sorts;
    Object.keys(sorts).forEach(function (key) {
      select.appendChild(option(sorts[key].label, key));
    });
    select.value = state.sort;
    select.addEventListener("change", function () {
      state.sort = select.value;
      scheduleRender();
    });
  }

  /* 当前推荐结果（全部候选）与翻页状态 */
  var recommendItems = [];
  var recommendPage = 1;
  var recommendPageSize = RECOMMEND_PAGE_SIZE;

  function buildPageSizeSelect() {
    var select = $("#recommend-pagesize");
    PAGE_SIZE_OPTIONS.forEach(function (n) {
      select.appendChild(option(n + " 条", String(n)));
    });
    select.value = String(recommendPageSize);
    select.addEventListener("change", function () {
      recommendPageSize = Number(select.value) || RECOMMEND_PAGE_SIZE;
      recommendPage = 1;
      renderRecommend();
    });
  }

  function renderRecommendCard(item, rank) {
    var r = item.record;
    var spec =
      (r.rooms > 0 ? r.rooms + "室" + r.halls + "厅" + r.baths + "卫" : "户型未标注") +
      " · " + fmt.fmtFixed(r.area, 1) + "㎡";
    var metro =
      r.metroDistance >= 0
        ? (r.metroStation ? r.metroStation + " · " : "") + "距地铁 " + fmt.fmtNum(r.metroDistance) + " 米"
        : "地铁距离未知";

    return (
      '<article class="rec-card">' +
        '<div class="rec-card__head">' +
          '<span class="rec-card__rank">TOP ' + rank + "</span>" +
          '<span class="rec-card__match">匹配度 <strong>' + item.match + "</strong></span>" +
        "</div>" +
        '<div class="rec-card__bar"><span style="width:' + item.match + '%"></span></div>' +
        '<h3 class="rec-card__title">' +
          escapeHtml(r.title || r.district + " · " + r.plate) +
        "</h3>" +
        '<p class="rec-card__meta">' +
          escapeHtml(r.district) + " · " + escapeHtml(r.plate) + " · " + escapeHtml(r.rentType) +
        "</p>" +
        '<p class="rec-card__price"><strong>' + fmt.fmtNum(r.rent) + "</strong><span>元/月</span>" +
          "<em>" + fmt.fmtFixed(r.unitPrice, 1) + " 元/㎡·月</em></p>" +
        '<p class="rec-card__spec">' + spec + " · " + escapeHtml(metro) + "</p>" +
        '<ul class="rec-card__reasons">' +
          item.reasons
            .map(function (reason) { return "<li>" + escapeHtml(reason) + "</li>"; })
            .join("") +
        "</ul>" +
      "</article>"
    );
  }

  function renderRecommend() {
    var list = $("#recommend-list");
    var sub = $("#recommend-sub");
    var countLabel = $("#recommend-count");
    var pagerWrap = $("#recommend-pager");
    var preset = global.RentStore.presets[state.preset] || { label: "均衡" };
    var total = recommendItems.length;

    if (!total) {
      sub.textContent = "当前条件下没有房源";
      countLabel.textContent = "";
      pagerWrap.innerHTML = "";
      list.innerHTML = '<p class="recommend__empty">把价格区间或筛选条件放宽一点，我再帮你找找。</p>';
      return;
    }

    var pages = Math.ceil(total / recommendPageSize);
    recommendPage = Math.min(Math.max(1, recommendPage), pages);
    var start = (recommendPage - 1) * recommendPageSize;
    var pageItems = recommendItems.slice(start, start + recommendPageSize);

    sub.textContent =
      "价格区间内共 " + fmt.fmtNum(total) + " 套，按「" + preset.label + "」权重打分，按" +
      (global.RentStore.sorts[state.sort] || { label: "推荐匹配度" }).label + "排序";
    countLabel.textContent = "第 " + recommendPage + " / " + pages + " 页";
    list.innerHTML = pageItems
      .map(function (item, index) { return renderRecommendCard(item, start + index + 1); })
      .join("");

    if (pages <= 1) {
      pagerWrap.innerHTML = "";
      return;
    }

    pagerWrap.innerHTML =
      '<button class="btn" type="button" data-page="' + (recommendPage - 1) + '"' +
        (recommendPage <= 1 ? " disabled" : "") + ">上一页</button>" +
      '<span class="pager__info">第 ' + recommendPage + " / " + pages + " 页</span>" +
      '<button class="btn" type="button" data-page="' + (recommendPage + 1) + '"' +
        (recommendPage >= pages ? " disabled" : "") + ">下一页</button>" +
      '<label class="pager__jump">跳至<input class="input-num pager__input" type="number" min="1" max="' +
        pages + '" value="' + recommendPage + '">页</label>';

    pagerWrap.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        if (button.disabled) return;
        var page = Number(button.dataset.page);
        if (!page || page === recommendPage || page < 1 || page > pages) return;
        recommendPage = page;
        renderRecommend();
      });
    });

    var jump = pagerWrap.querySelector(".pager__input");
    if (jump) {
      jump.addEventListener("change", function () {
        var page = Number(jump.value) || 1;
        page = Math.min(pages, Math.max(1, page));
        if (page === recommendPage) {
          jump.value = String(recommendPage);
          return;
        }
        recommendPage = page;
        renderRecommend();
      });
    }
  }

  /* ====================================================================== */
  /* 渲染调度                                                               */
  /* ====================================================================== */
  var currentAggregate = null;

  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    global.requestAnimationFrame(function () {
      renderQueued = false;
      renderAll();
    });
  }

  function renderAll() {
    var rows = global.RentStore.filter(state);
    var data = global.RentStore.aggregate(rows);
    currentAggregate = data;

    /* 推荐结果 = 当前筛选（含价格区间）下的全部房源，按所选排序方式排好，翻页展示 */
    recommendItems = global.RentStore.recommend(rows, state.preset, state.sort);
    recommendPage = 1;

    $("#result-count").textContent = "已筛选 " + fmt.fmtNum(data.count) + " / " +
      fmt.fmtNum(global.RentData.meta.count) + " 套";

    renderKpis(data);
    renderRecommend();
    renderCharts(data);
  }

  /* ====================================================================== */
  /* 启动                                                                   */
  /* ====================================================================== */
  function boot() {
    renderHeader();
    buildDistrictChips();
    buildSelects();
    bindPriceAndSwitch();
    bindThemeToggle();
    buildPresetChips();
    buildSortSelect();
    buildPageSizeSelect();

    /* 指标和筛选不依赖 ECharts，先渲染，保证首屏可用 */
    renderAll();

    var resizeTimer = null;
    global.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resizeCharts, 150);
    });

    global.loadECharts()
      .then(function () {
        initCharts();
        renderCharts(currentAggregate);
      })
      .catch(function (error) {
        console.warn("[rent-dashboard] ECharts 加载失败：", error);
        $("#chart-notice").hidden = false;
        CHART_DEFS.forEach(function (def) {
          var container = doc.getElementById(def.id);
          if (!container) return;
          container.innerHTML = '<div class="chart-empty">图表库未加载，暂时无法显示图表</div>';
        });
      });
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
