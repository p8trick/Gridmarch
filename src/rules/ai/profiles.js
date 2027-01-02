// AI 配置层（2.44）：指挥官的打分权重。换一套就是另一种性格；产兵数字以后随 production.js 搬进来。
export const DEFAULT = {
  lowHp: 45, lowFuel: .3,                 // 回去维修 / 补给
  joinHp: 45, joinTargetHp: 70,           // 合流
  boldRatio: 1.2, boldDay: 25, allInDay: 40,   // 什么时候放开打
  path: 300, cover: .015,                 // 靠近目标、掩体
  riskBold: .25, riskCapture: .6, risk: .9,    // 避险
  capture: 2500, captureStep: 120, captureHq: 6000, captureDone: 2000,
  dealt: 1.4, taken: .7, killValue: .4, kill: 800, attack: 150,
  stopCapture: 3000, guardHq: 2000,
  blockFactory: 2500,                        // 2.45 踩住对面兵工厂，让它出不了兵
  saveTurns: 1, saveEdge: 1.15,          // 产兵：最多攒几回合、强多少才值得攒
  lead: 3, strung: 250, escort: 400, exposed: .12,   // 阵型
  siegeDay: 20, siegeRatio: 1.5,           // 总攻时机
  outnumbered: 1.3, holdPath: .3, holdCover: 250, counter: .15, tie: 40,   // 局部攻守
  stallFrom: 12, stallDays: 6, stallSave: 3, stallHeavy: 1.6,   // 僵局
  focusIndirect: 1.8, focus: 1.4,
};
