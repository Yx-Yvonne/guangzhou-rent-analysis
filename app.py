from flask import Flask, render_template
from pyecharts import options as opts
from pyecharts.charts import Bar, Pie, Scatter
import pandas as pd

app = Flask(__name__)
df = pd.read_csv("rent_clean.csv", encoding="utf-8-sig")
df["单价"] = df["金额"] / df["房子大小"]


# 1. 各区房源数量柱状图
def bar_area_count() -> Bar:
    area_data = df.groupby("区").size().reset_index(name="count")
    c = (
        Bar()
        .add_xaxis(area_data["区"].tolist())
        .add_yaxis("房源数量", area_data["count"].tolist())
        .set_global_opts(title_opts=opts.TitleOpts(title="广州各区域房源数量"))
    )
    return c

# 2. 户型分布饼图
def pie_house_type() -> Pie:
    type_data = df.groupby("户型").size().reset_index(name="cnt")
    c = (
        Pie()
        .add("", list(zip(type_data["户型"], type_data["cnt"])))
        .set_global_opts(title_opts=opts.TitleOpts(title="户型分布"))
        .set_series_opts(label_opts=opts.LabelOpts(formatter="{b}: {c}"))
    )
    return c

# 3. 面积-租金散点图
def scatter_size_price() -> Scatter:
    c = (
        Scatter()
        .add_xaxis(df["房子大小"].tolist())
        .add_yaxis("租金", df["金额"].tolist())
        .set_global_opts(title_opts=opts.TitleOpts(title="面积-租金散点图"))
    )
    return c

@app.route("/")
def index():
    bar1 = bar_area_count().render_embed()
    pie1 = pie_house_type().render_embed()
    scatter1 = scatter_size_price().render_embed()
    total = len(df)
    avg_price = round(df["金额"].mean(), 2)
    avg_unit = round(df["单价"].mean(), 2)
    return render_template("index.html", bar1=bar1, pie1=pie1, scatter1=scatter1,
                           total=total, avg_price=avg_price, avg_unit=avg_unit)

if __name__ == "__main__":
    app.run(debug=True)