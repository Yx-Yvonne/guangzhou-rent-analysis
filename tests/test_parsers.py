"""解析器单元测试。

运行：python -m unittest discover -s tests -v
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline import parsers  # noqa: E402


class TestParseDescription(unittest.TestCase):
    def test_full_five_parts(self):
        result = parsers.parse_description("增城-新塘 | 合租 | 1室0厅0卫 | 5M² | 朝南-次卧")
        self.assertEqual(result.district, "增城")
        self.assertEqual(result.plate, "新塘")
        self.assertEqual(result.rent_type, "合租")
        self.assertEqual((result.rooms, result.halls, result.baths), (1, 0, 0))
        self.assertEqual(result.area_m2, 5.0)
        self.assertEqual(result.orientation, "南")

    def test_missing_area_and_orientation(self):
        result = parsers.parse_description("荔湾-窖口 | 整租 | 1室0厅1卫")
        self.assertEqual(result.district, "荔湾")
        self.assertIsNone(result.area_m2)
        self.assertIsNone(result.orientation)

    def test_only_area(self):
        result = parsers.parse_description("白云-同和 | 公寓")
        self.assertEqual(result.district, "白云")
        self.assertEqual(result.plate, "同和")

    def test_empty(self):
        result = parsers.parse_description(None)
        self.assertIsNone(result.district)
        self.assertEqual(parsers.split_desc("   "), [])

    def test_noise_district(self):
        result = parsers.parse_description("未知-未知 | 整租 | 1室0厅1卫")
        self.assertIsNone(result.district)


class TestParseLocation(unittest.TestCase):
    def test_three_levels(self):
        self.assertEqual(
            parsers.parse_location("南沙-进港大道-越秀滨海新城"),
            ("南沙", "进港大道", "越秀滨海新城"),
        )

    def test_placeholder_values(self):
        self.assertEqual(parsers.parse_location("未知位置"), (None, None, None))

    def test_nan(self):
        self.assertEqual(parsers.parse_location(float("nan")), (None, None, None))


class TestParseRent(unittest.TestCase):
    def test_plain_number(self):
        self.assertEqual(parsers.parse_rent("1800"), 1800)

    def test_with_unit(self):
        self.assertEqual(parsers.parse_rent("1800元/月"), 1800)

    def test_range_uses_midpoint(self):
        self.assertEqual(parsers.parse_rent("2580-3380"), 2980)

    def test_numeric_input(self):
        self.assertEqual(parsers.parse_rent(1500), 1500)

    def test_invalid(self):
        self.assertIsNone(parsers.parse_rent("面议"))


class TestParseArea(unittest.TestCase):
    def test_square_meter_symbol(self):
        self.assertEqual(parsers.parse_area("60.0㎡"), 60.0)

    def test_m2_ascii(self):
        self.assertEqual(parsers.parse_area("5M²"), 5.0)

    def test_float_input(self):
        self.assertEqual(parsers.parse_area(30.0), 30.0)

    def test_invalid(self):
        self.assertIsNone(parsers.parse_area("大面积"))


class TestParseLayout(unittest.TestCase):
    def test_standard(self):
        self.assertEqual(parsers.parse_layout("2室1厅1卫"), (2, 1, 1))

    def test_too_many_rooms(self):
        self.assertIsNone(parsers.parse_layout("30室1厅1卫"))

    def test_no_layout(self):
        self.assertIsNone(parsers.parse_layout("合租"))


class TestOrientation(unittest.TestCase):
    def test_prefixed(self):
        self.assertEqual(parsers.normalize_orientation("朝南-次卧"), "南")

    def test_repeated_chars(self):
        self.assertEqual(parsers.normalize_orientation("东南南"), "东南")
        self.assertEqual(parsers.normalize_orientation("南西南"), "西南")
        self.assertEqual(parsers.normalize_orientation("东东南"), "东南")

    def test_through_orientation(self):
        self.assertEqual(parsers.normalize_orientation("南北"), "南北")

    def test_empty_values(self):
        for raw in ("无窗", "众多朝向", "", None):
            self.assertEqual(parsers.normalize_orientation(raw), "未知")


class TestParseFloor(unittest.TestCase):
    def test_padded_floor(self):
        level, total = parsers.parse_floor("          中楼层                        （33层）")
        self.assertEqual(level, "中")
        self.assertEqual(total, 33)

    def test_top_floor_maps_to_high(self):
        level, _ = parsers.parse_floor("顶楼层（18层）")
        self.assertEqual(level, "高")

    def test_missing(self):
        self.assertEqual(parsers.parse_floor(None), ("未知", None))


class TestParseMetro(unittest.TestCase):
    def test_metro_station(self):
        line, station, distance, hit = parsers.parse_metro("距离13号线新塘地铁站1873米")
        self.assertTrue(hit)
        self.assertEqual(line, "13号线")
        self.assertEqual(station, "新塘")
        self.assertEqual(distance, 1873)

    def test_bus_station_is_ignored(self):
        self.assertEqual(parsers.parse_metro("距离新塘广场公交站164米"), (None, None, None, False))

    def test_empty(self):
        self.assertEqual(parsers.parse_metro(""), (None, None, None, False))


class TestParseTags(unittest.TestCase):
    def test_flags(self):
        tags = parsers.parse_tags("近地铁电梯房非一楼")
        self.assertTrue(tags["near_metro"])
        self.assertTrue(tags["has_elevator"])
        self.assertFalse(tags["has_private_bath"])

    def test_missing(self):
        tags = parsers.parse_tags(None)
        self.assertEqual(set(tags.values()), {False})


class TestNormalizeRentType(unittest.TestCase):
    def test_known(self):
        self.assertEqual(parsers.normalize_rent_type("整租"), "整租")

    def test_typo_becomes_unknown(self):
        self.assertEqual(parsers.normalize_rent_type("中交"), "未知")


if __name__ == "__main__":
    unittest.main()
