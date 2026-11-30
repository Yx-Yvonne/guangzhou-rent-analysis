/* ==========================================================================
   charts.js —— 图表配置层
   每个函数都只接收"聚合后的数据"、返回一个 ECharts option 对象。
   这里不初始化实例、不查 DOM，所以：
     · 想换图形 → 改这里；
     · 想换配色 → 改 tokens.css 里的 --chart-N；
     · 想换数据 → 改 store.js 的聚合。
   颜色全部从 CSS 变量读取，深浅主题切换后自动跟随。
   ========================================================================== */
(function (global) {
  "use strict";

  var paletteCache = null;
  var themeCache = null;

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function palette() {
    if (!paletteCache) {
      paletteCache = [];
      for (var i = 1; i <= 8; i++) paletteCache.push(cssVar("--chart-" + i));
    }
    return paletteCache;
  }

  function theme() {
    if (!themeCache) {
      themeCache = {
        text: cssVar("--text-muted"),
        title: cssVar("--text"),
        grid: cssVar("--chart-grid"),
        axis: cssVar("--chart-axis"),
        label: cssVar("--chart-label"),
        surface: cssVar("--surface"),
        border: cssVar("--border"),
        accent: cssVar("--accent"),
        font: cssVar("--font-sans")
      };
    }
    return themeCache;
  }

  /** 主题换了（深浅切换）之后必须调用，否则图表还会用旧颜色。 */
  function refreshTheme() {
    paletteCache = null;
    themeCache = null;
  }

  /* --- 通用格式化 -------------------------------------------------------- */
  function fmtNum(value) {
    if (value === null || value === undefined || isNaN(value)) return "-";
    return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function fmtFixed(value, digits) {
    if (value === null || value === undefined || isNaN(value)) return "-";
    return Number(value).toFixed(digits);
  }

  function fmtPercent(value) {
    return (value * 100).toFixed(1) + "%";
  }

  /* --- 通用 option 片段 -------------------------------------------------- */
  function baseOption() {
    var t = theme();
    return {
      animationDuration: 450,
      textStyle: { fontFamily: t.font, color: t.label, fontSize: 12 },
      tooltip: {
        backgroundColor: t.surface,
        borderColor: t.border,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: t.title, fontSize: 12.5, fontFamily: t.font },
        extraCssText: "border-radius:10px;box-shadow:0 10px 30px -18px rgba(15,33,65,.45);"
      }
    };
  }

  function categoryAxis(extra) {
    var t = theme();
    return Object.assign(
      {
        type: "category",
        axisLine: { lineStyle: { color: t.grid } },
        axisTick: { show: false },
        axisLabel: { color: t.label, fontSize: 11.5, margin: 10 }
      },
      extra || {}
    );
  }

  function valueAxis(extra) {
    var t = theme();
    return Object.assign(
      {
        type: "value",
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: t.grid, type: "dashed" } },
        axisLabel: { color: t.label, fontSize: 11.5 }
      },
      extra || {}
    );
  }

  function gridBox(extra) {
    return Object.assign({ left: 8, right: 16, top: 36, bottom: 4, containLabel: true }, extra || {});
  }

  /* ====================================================================== */
  /* 1. 各区房源数量 + 平均租金（柱 + 折线）                                 */
  /* ====================================================================== */
  function districtOption(data) {
    var p = palette();
    var names = data.byDistrict.map(function (d) { return d.name; });
    var counts = data.byDistrict.map(function (d) { return d.count; });
    var avgRents = data.byDistrict.map(function (d) { return d.avgRent; });
    var option = baseOption();

    option.grid = gridBox({ top: 44 });
    option.legend = {
      top: 0, right: 0, itemWidth: 10, itemHeight: 10, itemGap: 16,
      textStyle: { color: theme().label, fontSize: 12 }
    };
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var name = params[0].axisValue;
      var count = params[0].value;
      var avg = params[1] ? params[1].value : 0;
      return (
        "<b>" + name + "</b><br/>" +
        "房源数：" + fmtNum(count) + " 套<br/>" +
        "平均月租：" + fmtNum(avg) + " 元"
      );
    };
    option.xAxis = categoryAxis({ data: names, axisLabel: { color: theme().label, fontSize: 12 } });
    option.yAxis = [
      valueAxis({ name: "房源数", nameTextStyle: { color: theme().label, padding: [0, 0, 6, 0] } }),
      valueAxis({
        name: "平均月租(元)", nameTextStyle: { color: theme().label, padding: [0, 0, 6, 0] },
        splitLine: { show: false }
      })
    ];
    option.series = [
      {
        name: "房源数",
        type: "bar",
        data: counts,
        barMaxWidth: 34,
        itemStyle: {
          borderRadius: [6, 6, 0, 0],
          color: {
            type: "linear", x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: p[0] },
              { offset: 1, color: p[0] + "55" }
            ]
          }
        },
        emphasis: { itemStyle: { color: p[0] } }
      },
      {
        name: "平均月租",
        type: "line",
        yAxisIndex: 1,
        data: avgRents,
        smooth: true,
        symbol: "circle",
        symbolSize: 7,
        lineStyle: { width: 2.5, color: p[3] },
        itemStyle: { color: p[3], borderColor: theme().surface, borderWidth: 2 },
        label: {
          show: true, position: "top", color: p[3], fontSize: 11,
          formatter: function (param) { return fmtNum(param.value); }
        }
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 2. 各区平均单价（横向条形）                                             */
  /* ====================================================================== */
  function unitPriceOption(data) {
    var p = palette();
    var sorted = data.byDistrict.slice().sort(function (a, b) { return a.avgUnit - b.avgUnit; });
    var option = baseOption();

    option.grid = gridBox({ left: 4, right: 46, top: 8, bottom: 4 });
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var item = sorted[params[0].dataIndex];
      return (
        "<b>" + item.name + "</b><br/>" +
        "平均单价：" + fmtFixed(item.avgUnit, 1) + " 元/㎡·月<br/>" +
        "平均月租：" + fmtNum(item.avgRent) + " 元<br/>" +
        "房源数：" + fmtNum(item.count) + " 套"
      );
    };
    option.xAxis = valueAxis({ show: false });
    option.yAxis = categoryAxis({
      data: sorted.map(function (d) { return d.name; }),
      axisLabel: { color: theme().label, fontSize: 12 }
    });
    option.series = [
      {
        type: "bar",
        data: sorted.map(function (d) { return d.avgUnit; }),
        barMaxWidth: 16,
        itemStyle: {
          borderRadius: [0, 6, 6, 0],
          color: {
            type: "linear", x: 0, y: 0, x2: 1, y2: 0,
            colorStops: [
              { offset: 0, color: p[1] + "66" },
              { offset: 1, color: p[1] }
            ]
          }
        },
        label: {
          show: true, position: "right", color: theme().label, fontSize: 11.5,
          formatter: function (param) { return fmtFixed(param.value, 1); }
        }
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 3. 户型结构（环形）                                                    */
  /* ====================================================================== */
  function roomsOption(data) {
    var p = palette();
    var option = baseOption();

    option.tooltip.trigger = "item";
    option.tooltip.formatter = function (param) {
      return "<b>" + param.name + "</b><br/>" + fmtNum(param.value) + " 套（" +
        fmtPercent(param.value / data.count) + "）";
    };
    option.legend = {
      bottom: 0, left: "center", itemWidth: 9, itemHeight: 9, itemGap: 14,
      textStyle: { color: theme().label, fontSize: 12 }
    };
    option.series = [
      {
        type: "pie",
        radius: ["46%", "70%"],
        center: ["50%", "46%"],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: theme().surface, borderWidth: 3, borderRadius: 6 },
        label: {
          show: true, color: theme().label, fontSize: 12,
          formatter: function (param) { return param.name + "\n" + fmtPercent(param.value / data.count); }
        },
        labelLine: { length: 10, length2: 10, lineStyle: { color: theme().axis } },
        emphasis: {
          scale: true, scaleSize: 6,
          label: { fontWeight: 600, color: theme().title }
        },
        data: data.byRooms.map(function (item, index) {
          return {
            name: item.name,
            value: item.count,
            itemStyle: { color: p[index % p.length] }
          };
        })
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 4. 月租金分布（直方图 + 中位数参考线）                                  */
  /* ====================================================================== */
  function rentOption(data) {
    var p = palette();
    var option = baseOption();

    option.grid = gridBox({ top: 28 });
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var param = params[0];
      return "<b>" + param.axisValue + " 元</b><br/>" + fmtNum(param.value) + " 套（" +
        fmtPercent(param.value / data.count) + "）";
    };
    option.xAxis = categoryAxis({
      data: data.rentHist.labels,
      axisLabel: {
        color: theme().label, fontSize: 11, margin: 10,
        interval: function (index) { return index % 2 === 0; }
      }
    });
    option.yAxis = valueAxis({ name: "房源数", nameTextStyle: { color: theme().label } });
    option.series = [
      {
        type: "bar",
        data: data.rentHist.counts,
        barMaxWidth: 26,
        itemStyle: { color: p[2] + "cc", borderRadius: [4, 4, 0, 0] },
        emphasis: { itemStyle: { color: p[2] } },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: p[4], type: "dashed", width: 1.5 },
          label: {
            color: p[4], fontSize: 11.5, position: "insideEndTop",
            formatter: "中位数 " + fmtNum(data.rentHist.median) + " 元"
          },
          data: [{ xAxis: closestBinIndex(data.rentHist.labels, data.rentHist.median) }]
        }
      }
    ];
    return option;
  }

  /** 找到中位数落在哪个价格档，用于画参考线 */
  function closestBinIndex(labels, value) {
    var size = 500;
    var index = Math.floor(value / size);
    return Math.min(index, labels.length - 1);
  }

  /* ====================================================================== */
  /* 5. 朝向与单价                                                          */
  /* ====================================================================== */
  function orientationOption(data) {
    var p = palette();
    var sorted = data.byOrientation.slice().sort(function (a, b) { return b.avgUnit - a.avgUnit; });
    var option = baseOption();

    option.grid = gridBox({ top: 28 });
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var item = sorted[params[0].dataIndex];
      return "<b>" + item.name + "向</b><br/>平均单价：" + fmtFixed(item.avgUnit, 1) +
        " 元/㎡·月<br/>房源数：" + fmtNum(item.count) + " 套";
    };
    option.xAxis = categoryAxis({
      data: sorted.map(function (d) { return d.name; }),
      axisLabel: { color: theme().label, fontSize: 12 }
    });
    option.yAxis = valueAxis({ name: "元/㎡·月", nameTextStyle: { color: theme().label } });
    option.series = [
      {
        type: "bar",
        data: sorted.map(function (d) { return d.avgUnit; }),
        barMaxWidth: 30,
        itemStyle: { color: p[5] + "cc", borderRadius: [6, 6, 0, 0] },
        emphasis: { itemStyle: { color: p[5] } },
        label: {
          show: true, position: "top", color: theme().label, fontSize: 11,
          formatter: function (param) { return fmtFixed(param.value, 1); }
        }
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 6. 面积与月租金（散点）                                                 */
  /* ====================================================================== */
  function scatterOption(data) {
    var p = palette();
    var option = baseOption();

    option.grid = gridBox({ top: 30, right: 24 });
    option.tooltip.trigger = "item";
    option.tooltip.formatter = function (param) {
      return "面积：" + fmtFixed(param.value[0], 1) + " ㎡<br/>月租：" + fmtNum(param.value[1]) + " 元";
    };
    option.xAxis = valueAxis({
      name: "面积(㎡)", nameLocation: "end", nameGap: 12,
      nameTextStyle: { color: theme().label, align: "right" },
      splitLine: { lineStyle: { color: theme().grid, type: "dashed" } }
    });
    option.yAxis = valueAxis({ name: "月租(元)", nameTextStyle: { color: theme().label, align: "left" } });
    option.series = [
      {
        type: "scatter",
        data: data.scatter,
        symbolSize: 5,
        large: true,
        largeThreshold: 1200,
        itemStyle: { color: p[0], opacity: 0.32 },
        emphasis: { itemStyle: { opacity: 0.9, borderColor: theme().surface, borderWidth: 1 } },
        progressive: 2000
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 7. 各区租赁类型构成（堆叠柱）                                           */
  /* ====================================================================== */
  function typeOption(data) {
    var p = palette();
    var option = baseOption();

    option.grid = gridBox({ top: 40 });
    option.legend = {
      top: 0, left: 0, itemWidth: 9, itemHeight: 9, itemGap: 14,
      textStyle: { color: theme().label, fontSize: 12 }
    };
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.xAxis = categoryAxis({
      data: data.byType.districts,
      axisLabel: { color: theme().label, fontSize: 11.5, interval: 0, rotate: data.byType.districts.length > 8 ? 30 : 0 }
    });
    option.yAxis = valueAxis({ name: "房源数", nameTextStyle: { color: theme().label } });
    option.series = data.byType.series.map(function (series, index) {
      return {
        name: series.name,
        type: "bar",
        stack: "total",
        data: series.data,
        barMaxWidth: 30,
        itemStyle: {
          color: p[index % p.length],
          borderRadius: index === data.byType.series.length - 1 ? [5, 5, 0, 0] : 0
        },
        emphasis: { focus: "series" }
      };
    });
    return option;
  }

  /* ====================================================================== */
  /* 8. 板块平均租金 Top 10                                                 */
  /* ====================================================================== */
  function plateOption(data) {
    var p = palette();
    var sorted = data.byPlate.slice().sort(function (a, b) { return a.avgRent - b.avgRent; });
    var option = baseOption();

    option.grid = gridBox({ left: 4, right: 56, top: 8, bottom: 4 });
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var item = sorted[params[0].dataIndex];
      return "<b>" + item.name + "</b><br/>平均月租：" + fmtNum(item.avgRent) +
        " 元<br/>样本：" + fmtNum(item.count) + " 套";
    };
    option.xAxis = valueAxis({ show: false });
    option.yAxis = categoryAxis({
      data: sorted.map(function (d) { return d.name; }),
      axisLabel: { color: theme().label, fontSize: 11.5 }
    });
    option.series = [
      {
        type: "bar",
        data: sorted.map(function (d) { return d.avgRent; }),
        barMaxWidth: 15,
        itemStyle: {
          borderRadius: [0, 6, 6, 0],
          color: {
            type: "linear", x: 0, y: 0, x2: 1, y2: 0,
            colorStops: [
              { offset: 0, color: p[6] + "66" },
              { offset: 1, color: p[6] }
            ]
          }
        },
        label: {
          show: true, position: "right", color: theme().label, fontSize: 11,
          formatter: function (param) { return fmtNum(param.value); }
        }
      }
    ];
    return option;
  }

  /* ====================================================================== */
  /* 9. 到地铁站距离与租金                                                   */
  /* ====================================================================== */
  function metroOption(data) {
    var p = palette();
    var option = baseOption();

    option.grid = gridBox({ top: 44 });
    option.legend = {
      top: 0, right: 0, itemWidth: 10, itemHeight: 10, itemGap: 16,
      textStyle: { color: theme().label, fontSize: 12 }
    };
    option.tooltip.trigger = "axis";
    option.tooltip.axisPointer = { type: "shadow", shadowStyle: { color: "rgba(120,140,170,.10)" } };
    option.tooltip.formatter = function (params) {
      var name = params[0].axisValue;
      var rent = params[0].value;
      var count = params[1] ? params[1].value : 0;
      return "<b>步行距离 " + name + "</b><br/>平均月租：" + fmtNum(rent) +
        " 元<br/>房源数：" + fmtNum(count) + " 套";
    };
    option.xAxis = categoryAxis({
      data: data.byMetro.map(function (d) { return d.name; }),
      axisLabel: { color: theme().label, fontSize: 12 }
    });
    option.yAxis = [
      valueAxis({ name: "平均月租(元)", nameTextStyle: { color: theme().label } }),
      valueAxis({
        name: "房源数", nameTextStyle: { color: theme().label },
        splitLine: { show: false }
      })
    ];
    option.series = [
      {
        name: "平均月租",
        type: "bar",
        data: data.byMetro.map(function (d) { return d.avgRent; }),
        barMaxWidth: 40,
        itemStyle: {
          borderRadius: [6, 6, 0, 0],
          color: {
            type: "linear", x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: p[3] },
              { offset: 1, color: p[3] + "55" }
            ]
          }
        },
        label: {
          show: true, position: "top", color: theme().label, fontSize: 11,
          formatter: function (param) { return fmtNum(param.value); }
        }
      },
      {
        name: "房源数",
        type: "line",
        yAxisIndex: 1,
        data: data.byMetro.map(function (d) { return d.count; }),
        smooth: true,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2, color: p[7], type: "dashed" },
        itemStyle: { color: p[7] }
      }
    ];
    return option;
  }

  /* --- 对外接口 ---------------------------------------------------------- */
  global.RentCharts = {
    refreshTheme: refreshTheme,
    palette: palette,
    formatters: { fmtNum: fmtNum, fmtFixed: fmtFixed, fmtPercent: fmtPercent },
    build: {
      district: districtOption,
      unitPrice: unitPriceOption,
      rooms: roomsOption,
      rent: rentOption,
      orientation: orientationOption,
      scatter: scatterOption,
      type: typeOption,
      plate: plateOption,
      metro: metroOption
    }
  };
})(window);
