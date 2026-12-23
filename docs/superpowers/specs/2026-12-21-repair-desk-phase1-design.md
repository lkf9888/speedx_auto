# 维修开单台：第一期方案（草案，2026-12-21）

状态：待 Kevin 确认。未改代码，未改数据库。

## 已定
- 单据、客户、车辆全部存我们自己的系统，不写回 ALLDATA。
- ALLDATA 只用来查数据。订阅包含 Repair 和 Manage。
- 两个页面（Agent、开单台）读写同一套单据。

## 第一期做什么
1. 客户 / 车辆档案。
2. 独立开单页 `/workbench/orders` 和 `/workbench/orders/[单号]`，替代现在的弹出面板。
3. 按“维修项目”分组开单。
4. 撤销、自动保存草稿、版本恢复。
5. 工时手动填，标明来源；旁边一个按钮打开 ALLDATA。

第一期不做：Agent 侧边栏（第二期）、ALLDATA 自动查询（第三期，先看许可）。

## 页面
- **列表页**：一个搜索框（单号、客人、电话、车牌、VIN），按状态筛选。
- **开单页**
  - 顶部：客户、车辆、里程、状态。打字即搜，搜不到当场新建。
  - 中间：维修项目卡片，每项含工时行和零件行。
  - 右侧：这辆车的历史单；从历史单复制项目。
  - 底部固定：小计、GST、PST、合计、已付、欠款；撤销、保存、发给客人、PDF。
  - 手机上右侧栏收进抽屉。

## 流程：参考 ALLDATA 后简化

依据：2026-12-21 查看了 ALLDATA Shop Manager 的单据页、空白新单、客户查找、新客户表单和车辆选择（按“Audita 即 ALLDATA”理解）。未查看工时零件查询、收款、客户列表和套餐页。

### ALLDATA 现在的走法
新建单据 → 点 Customer → 弹出查找 → 点 New Customer → 客户表单（姓必填，另有名、电话、邮箱、地址、国家、省、城市、邮编、工价档、免税、额外授权人）→ 点 New Vehicle → 第二层弹窗选年/品牌/型号（或 VIN、车牌、自定义）→ Apply → 从 8 个方块里选要加哪类项目 → Draft → Estimate → Repair Order → Invoice → Post Payment。

### 我们的走法
**一个框找人找车 → 直接打项目 → 保存。**

| ALLDATA | 我们 |
|---|---|
| 客户和车辆分两个按钮 | 一个框输车牌、VIN、电话或姓名，选中车就同时带出客户 |
| 新客户三层弹窗 | 页面内一行展开：电话、姓名、车牌或 VIN；其余全部以后可补 |
| 姓、名分开，姓必填 | 一个“客户 / 公司名”框；电话和姓名至少一个 |
| 国家、省每次出现 | 默认 BC，收在“更多”里 |
| 8 个方块 | 一个输入框：套餐、这辆车做过的项目、手动工时/零件；费用、折扣、备注作为行类型 |
| Draft / Estimate / RO / Invoice 四个阶段 | 报价 → 施工 → 完工，欠款为 0 自动结单。“客人已同意”是一个标记。估价单、发票、收据是同一张单按状态出的 PDF |
| 点新建就出现一张空白草稿 | 有内容才保存、才取号 |
| 技师、服务顾问在右栏 | 默认带出，点一下改 |
| 整单免税只有一个开关 | 客户档案分别设 GST、PST 是否收 |

数据库状态值不用改（现有 `estimate / approved / in_progress / completed / closed` 保留，界面合并，结单自动推进）。

### 必须补上的字段
- 客户：公司名、**PST 号、是否免 PST**、默认工价、地址（选填）。现在 ALLDATA 里有公司客户把 PST 号和“不含 PST”写进客户名字；应该做成字段，开单自动去掉 PST，发票上自动印号码。
- 单据：进厂里程、技师、服务顾问、只给内部看的备注。
- 杂费：Shop supplies、HazMat 两项是否在用，待确认。

## 数据（迁移 008，在 auto-manager 仓库）
只新增，不改现有数据。沿用 006 的隔离方式（tenant_id、强制 RLS、不删除）。

| 表 | 字段 |
|---|---|
| `repair_customer` | 姓名或公司名、电话（归一化，用于查重）、邮箱、地址、PST 号、GST/PST 是否收、默认工价、备注、停用标记 |
| `repair_vehicle` | 客户、VIN、车牌、年/品牌/型号/发动机、最近里程、停用标记 |
| `repair_order` 加列 | `customer_id`、`vehicle_id`、技师、服务顾问，都可空（里程、备注现有） |

- 单据上现有的姓名、车辆文字保留，作为开单当时的快照；以后改档案不会改历史单。
- 电话相同只提示，不自动合并（一家人或公司可能共用电话）。
- 现有表里已有一个示例 `vehicle` 表，所以用 `repair_` 前缀。
- 维修项目存在版本的 `doc` 里（`jobs[]` 和行上的 `jobId`），不用建表。要同时改 `readDoc`、`applyOps`、PDF 和客人批准页，否则分组会被丢掉。旧单按“未分组”显示。

## 改单规则
- 任何状态都能改。已完工、已结单、已收款的单改动时必须写原因。
- 保存一次是一个版本，任意旧版本可恢复（恢复也是新版本）。
- 未保存的改动自动存在本机浏览器，支持逐步撤销。
- 只作废，不删除。收错款记一笔负数冲销（现有做法）。
- 客人批准后金额有变，应要求重新批准（开工时核对现有行为）。
- 现有的老板 / 员工权限限制保持不变。

## 实施顺序和上线
1. 迁移 008（auto-manager）。先在本地库验证。
2. 接口和开单页（speedx_auto），开发时用内存存储。
3. 审查、走一遍开单流程。
4. 上线：先跑迁移（需 Kevin 同意，先打快照），再合并部署。
- 回滚：撤销前端合并即可；新表和可空列留着不影响旧功能。
- 前提：现有工单的生产验收（接库方案第 1、6、7 步）先做完。

## 切换离开 ALLDATA Manage
- 历史客户和单据：向 ALLDATA 要导出，拿到后做一次性导入。在此之前，现有的“ALLDATA 单据”查询保留。
- 单号：现在从 1001 起。要不要接着 ALLDATA 的最后单号编，待定。
- 导出核对无误、跑稳之后，再考虑停订 Manage（只留 Repair）。停订前确认 Repair 是否单独可订。

## 发给 ALLDATA 的询问信（草稿，未发送）

> Subject: API / data access and data export for our ALLDATA account
>
> Hello,
>
> We are an independent repair shop in British Columbia and subscribe to ALLDATA Repair and ALLDATA Manage. We are building an internal system for our own estimates and customer records, and would like to keep using ALLDATA Repair as our source of labor times and repair information.
>
> 1. Do you offer an API or an approved integration that lets our internal system look up labor times and parts information for a specific vehicle, under our subscription?
> 2. If not, would you give written permission for our staff's own signed-in browser to read individual lookups, one at a time, at a staff member's request, with no bulk copying?
> 3. May we store the labor hours used on a job in our own repair orders?
> 4. How can we export our customers, vehicles and document history from ALLDATA Manage?
>
> Thank you.

## 待定
1. 单号是否接着 ALLDATA 编。
2. 询问信由谁发（账号持有人发最合适）。

## 车牌查车试查记录（2026-12-23）

- Kevin 用 CarsXE（`/v2/platedecoder`，`country=CA&state=BC`）自行试了 2 块 BC 车牌：两次都返回车型和 VIN，反馈“目前都正常、应该没问题”。
- 试查脚本在车型前打印 `None`：脚本最先打印 `year`，即这两次返回里没有可用的年份值（脚本未保存原始返回，未进一步核对）。
- 样本只有 2 个，不代表覆盖率和准确率。接入时：年份缺失就用返回的 VIN 走现有 vPIC 解码补齐；空字段不显示；拼车型描述前过滤空值。
- 尚未接入开单页。文档里不记车牌、VIN 或 key。
