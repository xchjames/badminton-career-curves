# 羽毛球单打生涯曲线（实验版）

1980–2026 年羽毛球男女单打球员的生涯评分曲线，可选最多 8 人对比，附评分方法和"按回合与按胜负"的数据解析。

网页：https://xchjames.github.io/badminton-career-curves/

这里是实验版，新功能先在这里试。赛果来自 BWF 顶级赛事和维基百科补录，评分模型为 Glicko-2。这个仓库只存放网页文件，由另一个仓库生成；`sync-from-official.py` 把正式版的网页和数据复制过来。

双打页（doubles.html，实验）：男双、女双、混双的组合与个人生涯曲线，数据 doubles-data.json 由 badminton-singles-ratings 的 doubles-curves.py 生成，同样由 `sync-from-official.py` 复制过来。

### 实验版首页数据

更新单打、双打数据和球员索引后，在本目录运行 `python build-home.py` 重新生成 `home-data.json`。首页只读取两份前十榜单所需的月度相对评分。球员页和对比页仍读取完整数据。正式版页面同步脚本会替换实验版同名页面，预览期间请保留本地改动。
