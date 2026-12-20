/* ==========================================================================
   store.js —— 数据仓库
   职责：把 rents.js 里的紧凑数组解码成可读对象，并提供筛选与聚合的纯函数。
   这里不碰 DOM、不碰 ECharts，所以可以单独跑测试，也方便以后换数据源。
   ========================================================================== */
(function (global) {
  "use strict";

  var RAW = global.RENT_DATA;
  if (!RAW) {
    throw new Error("没有找到 window.RENT_DATA：请先运行 python -m pipeline.build 生成 web/assets/data/rents.js");
  }

  var DICTS = RAW.dicts;
  var FLAGS = RAW.meta.flags;

  /* 数组下标含义，与 pipeline/config.py 的 WEB_RECORD_FIELDS 一一对应 */
  var IDX = {
    district: 0, plate: 1, rentType: 2, rooms: 3, halls: 4, baths: 5,
    area: 6, rent: 7, unitPrice: 8, orientation: 9, floorLevel: 10,
    totalFloors: 11, metroLine: 12, metroStation: 13, metroDistance: 14, flags: 15,
    title: 16
  };

  /* --- 解码 ------------------------------------------------------------- */
  var records = RAW.records.map(function (row) {
    var flags = row[IDX.flags];
    return {
      district: DICTS.district[row[IDX.district]],
      plate: DICTS.plate[row[IDX.plate]],
      rentType: DICTS.rentType[row[IDX.rentType]],
      rooms: row[IDX.rooms],
      halls: row[IDX.halls],
      baths: row[IDX.baths],
      area: row[IDX.area],
      rent: row[IDX.rent],
      unitPrice: row[IDX.unitPrice],
      orientation: DICTS.orientation[row[IDX.orientation]],
      floorLevel: DICTS.floorLevel[row[IDX.floorLevel]],
      totalFloors: row[IDX.totalFloors],
      metroLine: row[IDX.metroLine] >= 0 ? DICTS.metroLine[row[IDX.metroLine]] : "",
      metroStation: row[IDX.metroStation] >= 0 ? DICTS.metroStation[row[IDX.metroStation]] : "",
      metroDistance: row[IDX.metroDistance],
      nearMetro: (flags & FLAGS.near_metro) !== 0,
      hasElevator: (flags & FLAGS.has_elevator) !== 0,
      hasPrivateBath: (flags & FLAGS.has_private_bath) !== 0,
      title: row[IDX.title] || ""
    };
  });

  /* --- 统计小工具 -------------------------------------------------------- */
  function sum(list) {
    var total = 0;
    for (var i = 0; i < list.length; i++) total += list[i];
    return total;
  }

  function mean(list) {
    return list.length ? sum(list) / list.length : 0;
  }

  function median(list) {
    if (!list.length) return 0;
    var sorted = list.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  /* --- 分组小工具 -------------------------------------------------------- */
  function groupBy(list, keyFn) {
    var map = new Map();
    for (var i = 0; i < list.length; i++) {
      var key = keyFn(list[i]);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(list[i]);
    }
    return map;
  }

  /* --- 分档定义（改这里就能改图表的分组方式）---------------------------- */
  var ROOM_BUCKETS = [
    { name: "单间", test: function (r) { return r === 1; } },
    { name: "2 室", test: function (r) { return r === 2; } },
    { name: "3 室", test: function (r) { return r === 3; } },
    { name: "4 室及以上", test: function (r) { return r >= 4; } },
    { name: "未标注", test: function (r) { return !r || r <= 0; } }
  ];

  var RENT_BIN_SIZE = 500;
  var RENT_BIN_MAX = 10000;

  var METRO_BINS = [
    { name: "≤300m", min: 0, max: 300 },
    { name: "300–600m", min: 300, max: 600 },
    { name: "600m–1km", min: 600, max: 1000 },
    { name: "1–1.5km", min: 1000, max: 1500 },
    { name: "1.5–2km", min: 1500, max: 2000 },
    { name: ">2km", min: 2000, max: Infinity }
  ];

  /*: 板块排行榜至少要有这么多套，避免一条样本就冲到榜首 */
  var PLATE_MIN_SAMPLE = 30;

  /* --- 筛选 -------------------------------------------------------------- */
  /**
   * @param {Object} state  {district, rentType, rooms, minRent, maxRent, nearMetroOnly}
   * @returns {Array} 命中条件的房源
   */
  function filterRecords(state) {
    var district = state.district || "全部";
    var rentType = state.rentType || "全部";
    var rooms = state.rooms === null || state.rooms === undefined ? "全部" : String(state.rooms);
    var maxRent = state.maxRent === null || state.maxRent === undefined ? Infinity : Number(state.maxRent);
    var minRent = state.minRent === null || state.minRent === undefined ? -Infinity : Number(state.minRent);
    var nearMetroOnly = !!state.nearMetroOnly;

    return records.filter(function (item) {
      if (district !== "全部" && item.district !== district) return false;
      if (rentType !== "全部" && item.rentType !== rentType) return false;
      if (rooms !== "全部") {
        /* "5+" 表示五室及以上，其余按室数精确匹配 */
        if (rooms === "5+") {
          if (item.rooms < 5) return false;
        } else if (String(item.rooms) !== rooms) {
          return false;
        }
      }
      if (item.rent > maxRent) return false;
      if (item.rent < minRent) return false;
      if (nearMetroOnly && !item.nearMetro) return false;
      return true;
    });
  }

  /* --- 聚合 -------------------------------------------------------------- */
  /**
   * 一次遍历算出所有图表要用的数据，避免每个图各扫一遍。
   * @param {Array} rows 已筛选的房源
   */
  function aggregate(rows) {
    var rents = [];
    var unitPrices = [];
    var nearMetro = 0;
    var districtMap = groupBy(rows, function (r) { return r.district; });
    var typeMap = groupBy(rows, function (r) { return r.rentType; });
    var plateMap = groupBy(rows, function (r) { return r.plate; });
    var roomMap = {};
    var orientationMap = {};
    var metroBuckets = METRO_BINS.map(function (bin) { return { name: bin.name, rents: [] }; });
    var histCounts = new Array(Math.ceil(RENT_BIN_MAX / RENT_BIN_SIZE) + 1).fill(0);

    for (var i = 0; i < rows.length; i++) {
      var item = rows[i];
      rents.push(item.rent);
      unitPrices.push(item.unitPrice);
      if (item.nearMetro) nearMetro++;

      var roomKey = ROOM_BUCKETS.find(function (bucket) { return bucket.test(item.rooms); }).name;
      (roomMap[roomKey] = roomMap[roomKey] || []).push(item);
      (orientationMap[item.orientation] = orientationMap[item.orientation] || []).push(item);

      if (item.metroDistance >= 0) {
        for (var b = 0; b < METRO_BINS.length; b++) {
          if (item.metroDistance >= METRO_BINS[b].min && item.metroDistance < METRO_BINS[b].max) {
            metroBuckets[b].rents.push(item);
            break;
          }
        }
      }

      var binIndex = Math.min(Math.floor(item.rent / RENT_BIN_SIZE), histCounts.length - 1);
      histCounts[binIndex]++;
    }

    /* 各区：数量、平均租金、平均单价 */
    var byDistrict = DICTS.district.map(function (name) {
      var group = districtMap.get(name) || [];
      return {
        name: name,
        count: group.length,
        avgRent: Math.round(mean(group.map(function (r) { return r.rent; }))),
        avgUnit: round1(mean(group.map(function (r) { return r.unitPrice; })))
      };
    }).filter(function (item) { return item.count > 0; });

    /* 户型结构 */
    var total = rows.length || 1;
    var byRooms = ROOM_BUCKETS.map(function (bucket) {
      var group = roomMap[bucket.name] || [];
      return {
        name: bucket.name,
        count: group.length,
        share: group.length / total,
        avgRent: Math.round(mean(group.map(function (r) { return r.rent; })))
      };
    }).filter(function (item) { return item.count > 0; });

    /* 租金直方图 */
    var histLabels = [];
    for (var h = 0; h < histCounts.length; h++) {
      var base = h * RENT_BIN_SIZE;
      histLabels.push(h === histCounts.length - 1 ? "≥" + base : base + "–" + (base + RENT_BIN_SIZE));
    }

    /* 朝向 */
    var byOrientation = DICTS.orientation.map(function (name) {
      var group = orientationMap[name] || [];
      return {
        name: name,
        count: group.length,
        avgUnit: round1(mean(group.map(function (r) { return r.unitPrice; })))
      };
    }).filter(function (item) { return item.count > 0 && item.name !== "未知"; });

    /* 板块 Top N：先保证样本量，再按平均租金排 */
    var byPlate = Array.from(plateMap, function (entry) {
      var group = entry[1];
      return {
        name: entry[0],
        count: group.length,
        avgRent: Math.round(mean(group.map(function (r) { return r.rent; })))
      };
    })
      .filter(function (item) { return item.count >= PLATE_MIN_SAMPLE && item.name !== "未知"; })
      .sort(function (a, b) { return b.avgRent - a.avgRent; })
      .slice(0, 10);

    /* 租赁类型构成 */
    var typeNames = DICTS.rentType.filter(function (name) {
      return typeMap.has(name) && typeMap.get(name).length > 0 && name !== "未知";
    });
    var byType = {
      districts: byDistrict.map(function (item) { return item.name; }),
      series: typeNames.map(function (name) {
        return {
          name: name,
          data: byDistrict.map(function (item) {
            var group = typeMap.get(name) || [];
            return group.filter(function (r) { return r.district === item.name; }).length;
          })
        };
      })
    };

    /* 地铁距离分档 */
    var byMetro = metroBuckets
      .filter(function (bucket) { return bucket.rents.length > 0; })
      .map(function (bucket) {
        return {
          name: bucket.name,
          count: bucket.rents.length,
          avgRent: Math.round(mean(bucket.rents.map(function (r) { return r.rent; })))
        };
      });

    return {
      count: rows.length,
      kpi: {
        count: rows.length,
        avgRent: Math.round(mean(rents)),
        medianRent: Math.round(median(rents)),
        avgUnit: round1(mean(unitPrices)),
        nearMetroShare: rows.length ? nearMetro / rows.length : 0
      },
      byDistrict: byDistrict,
      byRooms: byRooms,
      rentHist: { labels: histLabels, counts: histCounts, median: Math.round(median(rents)) },
      scatter: sampleScatter(rows),
      byType: byType,
      byPlate: byPlate,
      byMetro: byMetro,
      byOrientation: byOrientation
    };
  }

  /**
   * 散点图抽样：17,000 个点画出来又慢又糊，最多取 4000 个，按固定步长等距抽样，
   * 保证每次筛选后的抽样方式一致（不会"随机跳点"）。
   */
  function sampleScatter(rows, limit) {
    limit = limit || 4000;
    var step = Math.max(1, Math.ceil(rows.length / limit));
    var points = [];
    for (var i = 0; i < rows.length; i += step) {
      points.push([rows[i].area, rows[i].rent]);
    }
    return points;
  }

  /* ====================================================================== */
  /* 推荐打分                                                               */
  /*                                                                        */
  /* 思路：在"当前筛选结果"里，对每套房源算 4 个 0~1 的分项分，再按偏好权重  */
  /* 加权求和，分高的排在前面。四个分项都能用大白话解释，所以卡片上可以告诉  */
  /* 用户"为什么推荐它"，而不是黑箱。                                        */
  /* ====================================================================== */

  /*: 四种偏好预设，权重之和为 1。想改推荐侧重点，改这里就行。 */
  var RECOMMEND_PRESETS = {
    balanced: {
      label: "均衡",
      weights: { price: 0.35, metro: 0.25, amenity: 0.2, orient: 0.2 }
    },
    value: {
      label: "性价比优先",
      weights: { price: 0.5, metro: 0.2, amenity: 0.15, orient: 0.15 }
    },
    commute: {
      label: "通勤优先",
      weights: { price: 0.25, metro: 0.5, amenity: 0.15, orient: 0.1 }
    },
    comfort: {
      label: "居住舒适",
      weights: { price: 0.2, metro: 0.15, amenity: 0.35, orient: 0.3 }
    }
  };

  /*: 朝向分：南向最好，未知给中性分 */
  var ORIENTATION_SCORE = {
    "南": 1, "南北": 1, "东南": 0.9, "西南": 0.9, "东西": 0.85,
    "东": 0.8, "西": 0.7, "东北": 0.7, "西北": 0.7
  };

  /*: 推荐结果的排序方式。界面上的"排序"下拉框直接用这里的键和标签。 */
  var RECOMMEND_SORTS = {
    match: {
      label: "推荐匹配度",
      compare: function (a, b) { return b.match - a.match || a.record.rent - b.record.rent; }
    },
    rentAsc: {
      label: "月租从低到高",
      compare: function (a, b) { return a.record.rent - b.record.rent; }
    },
    rentDesc: {
      label: "月租从高到低",
      compare: function (a, b) { return b.record.rent - a.record.rent; }
    },
    unitAsc: {
      label: "单价从低到高",
      compare: function (a, b) { return a.record.unitPrice - b.record.unitPrice; }
    },
    metroAsc: {
      label: "距地铁从近到远",
      compare: function (a, b) {
        var da = a.record.metroDistance < 0 ? 1e9 : a.record.metroDistance;
        var db = b.record.metroDistance < 0 ? 1e9 : b.record.metroDistance;
        return da - db;
      }
    }
  };

  /*: 地铁距离超过 2 公里按"一样远"处理，不再继续扣分 */
  var METRO_SCORE_CAP = 2000;
  /*: 没有地铁距离数据时给的中性分，避免把缺数据的房源抬得太高或压得太低 */
  var METRO_UNKNOWN_SCORE = 0.35;

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }

  function quantile(sorted, fraction) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
  }

  /** sorted 中"严格大于 value"的第一个下标，用来算"比多少比例的候选便宜" */
  function upperBound(sorted, value) {
    var low = 0;
    var high = sorted.length;
    while (low < high) {
      var mid = (low + high) >> 1;
      if (sorted[mid] <= value) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  /**
   * 四个分项：
   *   price   单价比候选里最便宜的 10% 到最贵的 10% 之间落在哪
   *   metro   距地铁越近越高（2 公里封顶）
   *   amenity 独立卫生间 / 电梯各占一半
   *   orient  朝向
   */
  function scoreRecord(record, ctx) {
    var priceScore = 1 - clamp01((record.unitPrice - ctx.p10) / ctx.span);
    var metroScore = record.metroDistance >= 0
      ? 1 - Math.min(record.metroDistance, METRO_SCORE_CAP) / METRO_SCORE_CAP
      : METRO_UNKNOWN_SCORE;
    var amenityScore = (record.hasPrivateBath ? 0.5 : 0) + (record.hasElevator ? 0.5 : 0);
    var orientScore = ORIENTATION_SCORE[record.orientation] || 0.5;
    var weights = ctx.weights;

    return {
      record: record,
      score:
        weights.price * priceScore +
        weights.metro * metroScore +
        weights.amenity * amenityScore +
        weights.orient * orientScore,
      signals: {
        priceScore: priceScore,
        metroScore: metroScore,
        amenityScore: amenityScore,
        orientScore: orientScore,
        /* 单价低于多少比例的候选房源 */
        cheaperShare: (ctx.total - upperBound(ctx.prices, record.unitPrice)) / ctx.total
      }
    };
  }

  /** 把分数翻译成人话，最多三条 */
  function buildReasons(record, signals) {
    var reasons = [];

    if (signals.cheaperShare >= 0.5) {
      reasons.push("单价比 " + Math.round(signals.cheaperShare * 100) + "% 的候选房源便宜");
    }
    if (record.metroDistance >= 0 && record.metroDistance <= 800) {
      reasons.push("距地铁仅 " + record.metroDistance + " 米");
    } else if (record.metroDistance > 800 && record.metroDistance <= METRO_SCORE_CAP) {
      reasons.push("距地铁 " + record.metroDistance + " 米");
    }
    if (record.hasPrivateBath && record.hasElevator) {
      reasons.push("独立卫生间 + 电梯");
    } else if (record.hasPrivateBath) {
      reasons.push("带独立卫生间");
    } else if (record.hasElevator) {
      reasons.push("带电梯");
    }
    if (signals.orientScore >= 0.9) {
      reasons.push(record.orientation + "向，采光更好");
    }
    if (!reasons.length) {
      reasons.push("综合评分靠前");
    }
    return reasons.slice(0, 3);
  }

  /**
   * 对候选房源逐套打分，并按指定方式排序；不截断，返回候选里的**全部**房源。
   * 页面上的翻页由 app.js 负责（每页 24 条）。
   *
   * @param {Array} rows       已经过筛选的房源（价格区间 / 区 / 类型 / 户型 / 近地铁）
   * @param {string} presetKey RECOMMEND_PRESETS 的键，决定四个分项的权重
   * @param {string} [sortKey] RECOMMEND_SORTS 的键，默认按匹配度
   * @returns {Array<{record: Object, match: number, reasons: string[]}>}
   */
  function recommendRecords(rows, presetKey, sortKey) {
    if (!rows.length) return [];
    var preset = RECOMMEND_PRESETS[presetKey] || RECOMMEND_PRESETS.balanced;

    var prices = rows
      .map(function (r) { return r.unitPrice; })
      .sort(function (a, b) { return a - b; });
    var p10 = quantile(prices, 0.1);
    var p90 = quantile(prices, 0.9);
    var ctx = {
      weights: preset.weights,
      prices: prices,
      total: rows.length,
      p10: p10,
      span: Math.max(1e-6, p90 - p10)
    };

    var items = rows.map(function (row) {
      var scored = scoreRecord(row, ctx);
      return {
        record: scored.record,
        match: Math.round(scored.score * 100),
        reasons: buildReasons(scored.record, scored.signals)
      };
    });

    var sort = typeof sortKey === "string" && RECOMMEND_SORTS[sortKey]
      ? RECOMMEND_SORTS[sortKey]
      : RECOMMEND_SORTS.match;
    items.sort(function (a, b) {
      return sort.compare(a, b) || a.record.rent - b.record.rent;
    });
    return items;
  }

  /* --- 对外接口 ---------------------------------------------------------- */
  global.RentData = {
    meta: RAW.meta,
    dicts: DICTS,
    records: records
  };

  global.RentStore = {
    all: function () { return records; },
    filter: filterRecords,
    aggregate: aggregate,
    recommend: recommendRecords,
    presets: RECOMMEND_PRESETS,
    sorts: RECOMMEND_SORTS,
    defaultPreset: "balanced",
    defaultSort: "match",
    median: median,
    mean: mean
  };
})(window);
