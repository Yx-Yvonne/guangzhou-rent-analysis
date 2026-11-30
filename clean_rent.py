import pandas as pd

df = pd.read_csv("guangzhou_rent.csv", encoding="utf-8-sig")

# 从【位置】拆分出区
df["区"] = df["位置"].str.split('-').str[0]

# 去重、删掉位置为空的
df = df.drop_duplicates()
df = df.dropna(subset=["位置"])

# 保存清洗好的数据
df.to_csv("rent_clean.csv", index=False, encoding="utf-8-sig")
print("✅ 清洗完成，生成 rent_clean.csv")
