/* ==========================================================================
   check_data.mjs —— 无浏览器自检脚本
   在 Node 里加载 rents.js + store.js + charts.js，验证：
     1. 数据行数与字段一致；
     2. 筛选逻辑正确；
     3. 聚合结果自洽（各部分加起来等于总数）；
     4. 九个图表配置都能正常生成。
   运行：node scripts/check_data.mjs
   ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(root, "web");

/* --- 构造一个最小的浏览器环境 ------------------------------------------ */
const sandbox = {
  console,
  map: undefined,
  getComputedStyle: () => ({
    getPropertyValue: (name) => {
      const colors = {
        "--chart-1": "#2563eb", "--chart-2": "#0ea5e9", "--chart-3": "#14b8a6",
        "--chart-4": "#f59e0b", "--chart-5": "#f97316", "--chart-6": "#8b5cf6",
        "--chart-7": "#ec4899", "--chart-8": "#64748b",
        "--text-muted": "#5b6b83", "--text": "#15233b", "--chart-grid": "#eef2f8",
        "--chart-axis": "#9aa9bd", "--chart-label": "#5b6b83", "--surface": "#ffffff",
        "--border": "#e3e9f2", "--accent": "#2563eb", "--font-sans": "system-ui"
      };
      return colors[name] || "#000000";
    }
  }),
  document: { documentElement: {} }
};
sandbox.window = sandbox;
vm.createContext(sandbox);

function load(relativePath) {
  const file = path.join(webDir, relativePath);
  vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: relativePath });
}

load("assets/data/rents.js");
load("assets/js/store.js");
load("assets/js/charts.js");

const data = sandbox.RentData;
const store = sandbox.RentStore;
const charts = sandbox.RentCharts;

const failures = [];
function check(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`  ✗ ${name}\n      ${error.message}`);
  }
}

console.log(`数据文件：${data.meta.count} 条记录\n`);

console.log("1) 数据完整性");
check("记录数与 meta.count 一致", () => {
  assert.equal(data.records.length, data.meta.count);
});
check("没有缺失的枚举值（区/类型/朝向）", () => {
  const bad = data.records.filter((r) => !r.district || !r.rentType || !r.orientation);
  assert.equal(bad.length, 0, `有 ${bad.length} 条记录字段为空`);
});
check("租金与面积都是正数", () => {
  const bad = data.records.filter((r) => !(r.rent > 0) || !(r.area > 0) || !(r.unitPrice > 0));
  assert.equal(bad.length, 0, `有 ${bad.length} 条记录数值异常`);
});
check("房源标题已解码（覆盖率 > 90%）", () => {
  const withTitle = data.records.filter((r) => r.title && r.title.length > 0).length;
  assert.ok(withTitle / data.records.length > 0.9, `标题覆盖 ${(withTitle / data.records.length * 100).toFixed(1)}%`);
});

console.log("\n2) 筛选逻辑");
check("按行政区筛选", () => {
  const rows = store.filter({ district: "天河" });
  assert.ok(rows.length > 0, "天河筛选结果为空");
  assert.equal(rows.filter((r) => r.district !== "天河").length, 0);
});
check("按室数精确筛选", () => {
  const rows = store.filter({ rooms: "1" });
  assert.ok(rows.length > 0);
  assert.equal(rows.filter((r) => r.rooms !== 1).length, 0);
});
check("5+ 表示五室及以上", () => {
  const rows = store.filter({ rooms: "5+" });
  assert.equal(rows.filter((r) => r.rooms < 5).length, 0);
});
check("租金上限生效", () => {
  const rows = store.filter({ maxRent: 3000 });
  assert.equal(rows.filter((r) => r.rent > 3000).length, 0);
});
check("只看近地铁", () => {
  const rows = store.filter({ nearMetroOnly: true });
  assert.ok(rows.length > 0);
  assert.equal(rows.filter((r) => !r.nearMetro).length, 0);
});
check("多条件组合", () => {
  const rows = store.filter({ district: "白云", rentType: "整租", rooms: "2", maxRent: 5000 });
  rows.forEach((r) => {
    assert.equal(r.district, "白云");
    assert.equal(r.rentType, "整租");
    assert.equal(r.rooms, 2);
    assert.ok(r.rent <= 5000);
  });
});

console.log("\n3) 聚合自洽");
const all = store.aggregate(store.filter({}));
check("总数与全量一致", () => {
  assert.equal(all.count, data.meta.count);
});
check("各区数量之和 = 总数", () => {
  const total = all.byDistrict.reduce((sum, d) => sum + d.count, 0);
  assert.equal(total, all.count);
});
check("户型分档之和 = 总数", () => {
  const total = all.byRooms.reduce((sum, d) => sum + d.count, 0);
  assert.equal(total, all.count);
});
check("直方图各档之和 = 总数", () => {
  const total = all.rentHist.counts.reduce((a, b) => a + b, 0);
  assert.equal(total, all.count);
});
check("散点已抽样且不超过 4000 点", () => {
  assert.ok(all.scatter.length > 0 && all.scatter.length <= 4000, `实际 ${all.scatter.length}`);
});
check("板块榜单最多 10 项且样本 ≥ 30", () => {
  assert.ok(all.byPlate.length <= 10);
  all.byPlate.forEach((item) => assert.ok(item.count >= 30, `${item.name} 样本 ${item.count}`));
});
check("KPI 数值合理", () => {
  assert.ok(all.kpi.avgRent > 0 && all.kpi.medianRent > 0);
  assert.ok(all.kpi.nearMetroShare >= 0 && all.kpi.nearMetroShare <= 1);
});
check("空结果不会算出 NaN", () => {
  const empty = store.aggregate(store.filter({ maxRent: 1 }));
  assert.equal(empty.count, 0);
  assert.ok(Number.isFinite(empty.kpi.avgRent));
  assert.equal(empty.byDistrict.length, 0);
});
check("中位数计算正确", () => {
  assert.equal(store.median([1, 2, 3]), 2);
  assert.equal(store.median([1, 2, 3, 4]), 2.5);
  assert.equal(store.median([]), 0);
});

console.log("\n4) 图表配置");
const builders = charts.build;
Object.keys(builders).forEach((key) => {
  check(`${key} 能生成合法 option`, () => {
    const option = builders[key](all);
    assert.ok(option && typeof option === "object", "没有返回对象");
    assert.ok(Array.isArray(option.series) && option.series.length > 0, "缺少 series");
    assert.ok(option.xAxis || option.series[0].type === "pie", "缺少坐标轴");
    const json = JSON.stringify(option.series, (k, v) => (typeof v === "function" ? "[fn]" : v));
    assert.ok(!json.includes("undefined"), "series 里出现了 undefined");
    assert.ok(!json.includes("NaN"), "series 里出现了 NaN");
  });
});

console.log("\n5) 图表配色来自 CSS 变量");
check("调色板读到 8 个有效颜色", () => {
  const palette = charts.palette();
  assert.equal(palette.length, 8);
  palette.forEach((color) => assert.match(color, /^#[0-9a-f]{6}$/i));
});

console.log("\n6) 推荐");
check("推荐返回候选里的全部房源", () => {
  const rows = store.filter({ district: "天河", minRent: 1500, maxRent: 3000 });
  assert.ok(rows.length > 0, "天河 1500~3000 应有房源");
  assert.equal(store.recommend(rows, "balanced").length, rows.length);
});
check("价格区间筛选生效（含下限）", () => {
  const rows = store.filter({ minRent: 1500, maxRent: 3000 });
  assert.ok(rows.length > 0);
  rows.forEach((r) => {
    assert.ok(r.rent >= 1500, `租金 ${r.rent} 低于下限`);
    assert.ok(r.rent <= 3000, `租金 ${r.rent} 高于上限`);
  });
});
check("匹配度在 0~100 之间且默认按匹配度从高到低", () => {
  const list = store.recommend(store.all(), "balanced");
  list.forEach((item) => assert.ok(item.match >= 0 && item.match <= 100, `match=${item.match}`));
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i - 1].match >= list[i].match, "排序不是从高到低");
  }
});
check("每条推荐都带 1~3 条理由", () => {
  store.recommend(store.all(), "balanced").forEach((item) => {
    assert.ok(Array.isArray(item.reasons) && item.reasons.length > 0 && item.reasons.length <= 3);
  });
});
check("推荐只来自当前筛选结果", () => {
  const rows = store.filter({ district: "天河", maxRent: 3000 });
  const list = store.recommend(rows, "value");
  assert.ok(list.length > 0, "天河 3000 元内应有推荐");
  list.forEach((item) => {
    assert.equal(item.record.district, "天河");
    assert.ok(item.record.rent <= 3000);
  });
});
check("排序方式生效：月租从低到高", () => {
  const rows = store.filter({ district: "天河", maxRent: 3000 });
  const list = store.recommend(rows, "balanced", "rentAsc");
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i - 1].record.rent <= list[i].record.rent, "不是按租金升序");
  }
});
check("排序方式生效：距地铁从近到远", () => {
  const rows = store.filter({ district: "天河" });
  const list = store.recommend(rows, "balanced", "metroAsc");
  const dist = (item) => (item.record.metroDistance < 0 ? 1e9 : item.record.metroDistance);
  for (let i = 1; i < list.length; i++) {
    assert.ok(dist(list[i - 1]) <= dist(list[i]), "不是按地铁距离升序");
  }
});
check("不同偏好给出不同结果", () => {
  const keys = (preset) => store.recommend(store.all(), preset).slice(0, 50).map((i) => i.record.rent + "|" + i.record.plate);
  assert.notDeepEqual(keys("value"), keys("commute"));
});
check("候选为空时返回空数组", () => {
  assert.equal(store.recommend([], "balanced").length, 0);
});
check("候选较少时全部返回", () => {
  const rows = store.filter({ district: "从化", maxRent: 1600 });
  const list = store.recommend(rows, "balanced");
  assert.equal(list.length, rows.length);
  assert.ok(list.length > 0);
});

const total = failures.length;
console.log(
  total === 0
    ? "\n全部检查通过 ✅"
    : `\n有 ${total} 项检查未通过 ❌`
);
if (total > 0) {
  process.exitCode = 1;
}
