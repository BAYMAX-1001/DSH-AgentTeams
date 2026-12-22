Feature: 事项管理
  Scenario: 概览
    Then GET /api/overview 响应包含字段 count
    And GET /api/overview 页面显示“项目首页”
    And GET /api/issues/list 响应包含字段 items
    And GET /api/issues/list 页面显示“事项管理”
  Scenario: 搜索不存在的名称
    Given 进入事项管理
    When 按不存在的关键词搜索
    Then 列表应为空
  Scenario: 翻页保持筛选结果
    Given 筛选命中至少四条事项
    When 点击下一页
    Then 第二页不应重复第一页的事项
