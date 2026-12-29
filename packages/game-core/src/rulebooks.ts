// packages/game-core/src/rulebooks.ts
// 纯同步同构规则说明书模块（零 DOM / Node / 定时器依赖，完全兼容 Web、Node 与 Android QuickJS）

import {
  COLLAB_MOD_REGISTRY,
  getCollabModById,
  type CollabModSpec,
  type CollabSpecialCardTemplate,
} from './mods/collabSdk';
import { ACTIVE_MODS } from './mods/registry';
import type {
  ActionTag,
  Card,
  CardColor,
  CardFace,
  CardSide,
  CardValue,
  HouseRules,
} from './types';

/** 说明书核心机制分步条目 */
export interface RulebookMechanicStep {
  step: number;
  title: string;
  detail: string;
}

/** 说明书特殊功能牌图鉴条目（左侧直接复用 UnoCard 缩略渲染） */
export interface RulebookCardEntry {
  id: string;
  title: string;
  /** 预览激活面：Flip 黑暗面专属牌设为 'dark' */
  side: CardSide;
  /** 牌面阵营/类别角标（如「经典功能牌」「光明面」「黑暗面」「无情万能牌」「联名专属」） */
  categoryBadge: string;
  /** 牌面颜色说明（如「四色各 2 张」「四色万能」） */
  colorLabel: string;
  /** 张数说明标签（如「共 8 张（每色 2 张）」） */
  countLabel: string;
  /** 该类卡牌在整副牌库中的总张数 */
  totalCount: number;
  /** 单张局末计分值 */
  score: number;
  /** 计分展示文案（如「20 分」「50 分」「按面值 0 / 7 分」） */
  scoreLabel: string;
  /** 详细技能与结算规则说明 */
  description: string;
  /** 供前端 <UnoCard size="sm" /> 直接复用的标准卡牌结构 */
  previewCard: Card;
}

/** 说明书可选细项房规条目 */
export interface RulebookHouseRuleItem {
  key: keyof HouseRules;
  title: string;
  defaultLabel: string;
  description: string;
}

/** 单个 UNO 规则模组的完整说明书结构 */
export interface ModRulebook {
  modId: string;
  modName: string;
  badge: string;
  /** 整副牌库总张数 */
  deckCount: number;
  /** 顶部展示的牌库张数标签（如「108 张标准牌库」「112 张双面牌库」） */
  deckTag: string;
  /** 一句话核心定位 */
  summary: string;
  /** 牌库组成明细说明 */
  deckComposition: string;
  /** 获胜与计分条件 */
  winCondition: string;
  /** 核心机制分步拆解 */
  coreMechanics: RulebookMechanicStep[];
  /** 特殊功能牌完整图鉴 */
  specialCards: RulebookCardEntry[];
  /** 当前模式支持的可选细项房规说明 */
  houseRules: RulebookHouseRuleItem[];
}

const RULEBOOK_MOD_ALIASES: Record<string, string> = {
  'uno-classic': 'classic',
  'uno-flip': 'flip',
  'uno-no-mercy': 'no-mercy',
  'collab-superstar': 'uno-collab-superstar',
};

const COLOR_CN_LABELS: Record<string, string> = {
  red: '红色',
  yellow: '黄色',
  green: '绿色',
  blue: '蓝色',
  pink: '粉色',
  teal: '青色',
  orange: '橙色',
  purple: '紫色',
  wild: '四色万能',
  each_color: '红/黄/绿/蓝四色',
};

function makePreviewCard(params: {
  id: string;
  color: CardColor;
  value: CardValue;
  score: number;
  side?: CardSide;
  actionTags?: ActionTag[];
  title?: string;
  badgeIcon?: string;
  skillDescription?: string;
  assetKey?: string;
}): Card {
  const face: CardFace = {
    color: params.color,
    value: params.value,
    score: params.score,
    actionTags:
      params.actionTags ??
      (params.color === 'wild' ? ['wild', 'choose_color'] : ['action']),
    title: params.title,
    badgeIcon: params.badgeIcon,
    skillDescription: params.skillDescription,
    description: params.skillDescription,
    assetKey: params.assetKey,
  };

  if (params.side === 'dark') {
    return {
      id: params.id,
      lightFace: {
        color: 'red',
        value: '1',
        score: 1,
        actionTags: ['number'],
      },
      darkFace: face,
    };
  }

  return {
    id: params.id,
    lightFace: face,
  };
}

const COMMON_FLOW_HOUSE_RULES: RulebookHouseRuleItem[] = [
  {
    key: 'drawUntilPlayable',
    title: '摸到能出为止',
    defaultLabel: '默认关闭',
    description:
      '关闭时无牌可出仅摸 1 张；开启后点击摸牌将连续抽牌，直到抽到一张当前合法可打出的牌为止。',
  },
  {
    key: 'allowJumpIn',
    title: '同牌跨回合抢出 (Jump-in)',
    defaultLabel: '默认关闭',
    description:
      '开启后，只要桌面未处于罚牌结算或弹窗等待状态，任何玩家持有与弃牌堆顶牌「颜色与点数/符号完全一致」的有色牌均可跨回合插队抢出，回合顺序随之接续。',
  },
  {
    key: 'initialHandSize',
    title: '起始发牌张数',
    defaultLabel: '默认 7 张',
    description: '房主可在大厅切换每位玩家开局初始手牌为 5 张（快节奏）、7 张（官方标准）或 10 张（策略长局）。',
  },
  {
    key: 'targetScore',
    title: '胜利结算赛制',
    defaultLabel: '默认单局决胜',
    description:
      '支持「单局决胜（清空手牌即胜）」或「200 分 / 500 分多局积分制（每局赢家收割其余玩家剩余手牌分值，率先达标者夺冠）」。',
  },
  {
    key: 'autoHostAfk',
    title: '断线 / 30 秒超时自动托管',
    defaultLabel: '默认开启',
    description:
      '玩家切后台断线超过 8 秒或本回合思考超过 30 秒无操作时，由房主权威引擎自动代打，防止联机卡桌。',
  },
];

const CLASSIC_STACK_AND_CHALLENGE_RULES: RulebookHouseRuleItem[] = [
  {
    key: 'allowStacking',
    title: '允许罚牌叠加 (+2 / +4)',
    defaultLabel: '默认开启',
    description:
      '面对上家打出的 +2 或 +4 时，可打出同级（或按房规更高阶）罚牌将抽牌惩罚累加顺延给下家；关闭则受罚下家必须立即摸牌并跳过回合。',
  },
  {
    key: 'allowWildDraw4OnDraw2',
    title: '允许将王牌 +4 叠在 +2 之上',
    defaultLabel: '默认开启',
    description:
      '在开启罚牌叠加的前提下，允许被 +2 锁定的玩家直接打出王牌 +4 继续升级罚牌链（但 +4 罚牌链仅能用另一张 +4 续叠）。',
  },
  {
    key: 'enableWildDraw4Challenge',
    title: '王牌 +4 合法性质疑机制',
    defaultLabel: '默认开启',
    description:
      '上家在非叠牌状态下打出王牌 +4 时，受罚下家可弹窗选择「接受 +4」或「发起质疑」：抓中违规虚张声势罚上家 4 张，误判合法出牌则质疑者反罚 6 张并跳过回合。',
  },
];

/** 1. UNO 经典版 (108 张) */
const CLASSIC_RULEBOOK: ModRulebook = {
  modId: 'classic',
  modName: 'UNO 经典版',
  badge: '官方标准',
  deckCount: 108,
  deckTag: '108 张标准牌库',
  summary: '原汁原味 108 张官方规则，涵盖颜色/数字匹配、+2/+4 叠牌传递、王牌 +4 虚张声势质疑与剩 1 张抢喊 UNO。',
  deckComposition:
    '共 108 张：红、黄、绿、蓝四色中，每色数字 0 各 1 张（4 张），数字 1~9 各 2 张（72 张），跳过 / 反转 / +2 各 2 张（24 张）；另有四色变色万能牌 4 张、王牌 +4 共 4 张。',
  winCondition:
    '率先出完手中最后一张牌的玩家赢得本局。若开启积分赛制（200 / 500 分），赢家按其余玩家剩余手牌计分（数字牌按面值、功能牌 20 分、万能牌 50 分），率先达到目标分者夺得总冠军。',
  coreMechanics: [
    {
      step: 1,
      title: '发牌与颜色 / 数字匹配出牌',
      detail:
        '开局每人默认分发 7 张手牌并翻开 1 张起始底牌（翻到王牌 +4 自动重洗）。轮到自己回合时，必须打出一张与当前桌面「激活颜色相同」或「数字 / 符号相同」的牌，或打出黑色万能牌。',
    },
    {
      step: 2,
      title: '摸牌与过牌规则',
      detail:
        '若手中无匹配牌（或不想出牌），点击摸牌堆摸 1 张牌：若刚摸到的这张牌恰好合法可出，可立即点击打出，也可点击「保留手牌过牌」结束本回合（不可在摸牌后改打手中原有的旧牌）。',
    },
    {
      step: 3,
      title: '双人局反转等效跳过',
      detail:
        '三人及以上对局中，「反转牌」将顺时针与逆时针出牌顺序调转；当场上仅有 2 名玩家时，打出「反转牌」直接等效于「跳过」对手回合，由出牌者立即再出一张！',
    },
    {
      step: 4,
      title: '王牌 +4 合法限制与质疑奖惩',
      detail:
        '官方规则规定：仅当出牌者手中「没有任何与当前桌面激活颜色相同的有色牌」时，打出王牌 +4 才算合法（持有异色同数字牌或普通万能牌不算违规；但持有同色牌仍强行打 +4 属于虚张声势 Bluffing）。受罚下家可选择质疑——质疑成功（抓到上家藏有同色牌）：违规上家替你罚摸 4 张牌，且本回合归你正常出牌；质疑失败（上家确实无同色牌）：质疑者加重罚摸 6 张牌并跳过回合！',
    },
    {
      step: 5,
      title: '剩 1 张喊 UNO 与抓漏喊罚 2 张',
      detail:
        '打出倒数第二张牌使手牌仅剩 1 张时，必须在出牌前开启「预喊 UNO」或出牌后第一时间点击桌面中央「抢喊 UNO!」。在下一位玩家行动前，若未及时喊 UNO 且被任意对手点击「抓漏喊 UNO!」，漏喊者立即被罚摸 2 张牌。',
    },
  ],
  specialCards: [
    {
      id: 'classic_skip',
      title: '跳过牌 (Skip)',
      side: 'light',
      categoryBadge: '有色功能牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '共 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '按颜色或同符号匹配打出，强制封锁下家本回合行动权，直接轮到再下一位玩家；开局首张底牌翻出跳过时首位玩家跳过首回合。',
      previewCard: makePreviewCard({
        id: 'rb_classic_skip',
        color: 'red',
        value: 'skip',
        score: 20,
        actionTags: ['action', 'skip'],
      }),
    },
    {
      id: 'classic_reverse',
      title: '反转牌 (Reverse)',
      side: 'light',
      categoryBadge: '有色功能牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '共 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '立即调转全场顺时针 / 逆时针出牌方向。双人单挑局中等效于「跳过」对手，出牌者可连续行动。',
      previewCard: makePreviewCard({
        id: 'rb_classic_reverse',
        color: 'blue',
        value: 'reverse',
        score: 20,
        actionTags: ['action', 'reverse'],
      }),
    },
    {
      id: 'classic_draw2',
      title: '罚摸两张 (+2 / Draw Two)',
      side: 'light',
      categoryBadge: '有色罚牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '共 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '令下家摸 2 张牌并跳过其出牌回合。若房规开启「允许叠牌」，下家可打出任意颜色 +2（或按房规叠 +4）将累计罚牌继续传给再下一家。',
      previewCard: makePreviewCard({
        id: 'rb_classic_draw2',
        color: 'green',
        value: 'draw2',
        score: 20,
        actionTags: ['action', 'draw', 'stackable'],
      }),
    },
    {
      id: 'classic_wild',
      title: '变色万能牌 (Wild)',
      side: 'light',
      categoryBadge: '万能牌',
      colorLabel: '四色万能',
      countLabel: '共 4 张',
      totalCount: 4,
      score: 50,
      scoreLabel: '50 分',
      description: '非罚牌锁定状态下，无论当前桌面是什么颜色均可随时打出，并从红、黄、绿、蓝四色中任选一种作为接下来的激活颜色。',
      previewCard: makePreviewCard({
        id: 'rb_classic_wild',
        color: 'wild',
        value: 'wild',
        score: 50,
        actionTags: ['wild', 'choose_color'],
      }),
    },
    {
      id: 'classic_wild_draw4',
      title: '王牌 +4 (Wild Draw 4)',
      side: 'light',
      categoryBadge: '可质疑王牌',
      colorLabel: '四色万能',
      countLabel: '共 4 张',
      totalCount: 4,
      score: 50,
      scoreLabel: '50 分',
      description:
        '指定新激活颜色并令下家摸 4 张牌且跳过回合。仅在手中无匹配前一个激活颜色的有色牌时打出才合法；下家质疑抓中虚张声势罚你 4 张，若你合法出牌则质疑者反罚 6 张！',
      previewCard: makePreviewCard({
        id: 'rb_classic_wd4',
        color: 'wild',
        value: 'wild_draw4',
        score: 50,
        actionTags: ['wild', 'draw', 'stackable', 'choose_color', 'challengeable'],
      }),
    },
  ],
  houseRules: [...CLASSIC_STACK_AND_CHALLENGE_RULES, ...COMMON_FLOW_HOUSE_RULES],
};

/** 2. UNO Flip! 双面翻转版 (112 张) */
const FLIP_RULEBOOK: ModRulebook = {
  modId: 'flip',
  modName: 'UNO Flip! 双面翻转版',
  badge: '官方双面变体',
  deckCount: 112,
  deckTag: '112 张明暗双面牌库',
  summary: '112 张正反双面卡牌！光明面温和试探，一旦打出 FLIP 翻转牌，全员手牌与牌堆同步翻入高能残酷的黑暗面。',
  deckComposition:
    '共 112 张双面牌（无数字 0，明暗两面在开局通过 RNG 独立洗牌配对防记牌）：光明面（红/黄/绿/蓝）含 1~9 每色各 2 张（72 张）、+1 / 跳过 / 反转 / Flip 每色各 2 张（32 张）、变色万能 4 张、万能 +2 共 4 张；黑暗面（粉/青/橙/紫）含 1~9 每色各 2 张（72 张）、+5 / 跳过全员 / 反转 / Flip 每色各 2 张（32 张）、黑暗变色万能 4 张、万能摸至指定色 4 张。',
  winCondition:
    '无论当前处于光明面还是黑暗面，率先打光手牌者立即获胜！积分赛制下按获胜瞬间所处「当前激活面」统计对手剩余手牌分值（数字牌 1~9 分，+1 为 10 分，跳过/反转/Flip/+5 为 20 分，跳过全员 30 分，变色万能 40 分，万能 +2 为 50 分，万能摸至指定色高达 60 分）。',
  coreMechanics: [
    {
      step: 1,
      title: '明暗双面结构与独立配对',
      detail:
        '每张卡牌均拥有「光明面（红/黄/绿/蓝）」与「黑暗面（粉/青/橙/紫）」两套牌面属性。每局默认从光明面开局（若首张翻开的起始底牌恰好是 Flip 牌，则开局直接切入黑暗面）。',
    },
    {
      step: 2,
      title: '打出 FLIP 同步翻转全场',
      detail:
        '任意玩家打出「Flip 翻转牌」后，中央弃牌堆、摸牌堆以及场上所有玩家的整副手牌立即同步翻转到另一面（光明面 ⇄ 黑暗面）！桌面新的激活颜色自动取刚打出的那张 Flip 牌翻转后的背面颜色（若背面为万能牌则回退为该面默认首色）。',
    },
    {
      step: 3,
      title: '光明面节奏 vs 黑暗面重火力',
      detail:
        '光明面仅有温和的「+1」与「万能 +2」；一旦翻入黑暗面，惩罚瞬间升级为直接摸 5 张并跳过的「+5」、可让自己连续出牌的「跳过全员 (Skip Everyone)」，以及最致命的「万能摸至指定色 (Wild Draw Color)」。官方 Flip 规则默认关闭罚牌叠加。',
    },
    {
      step: 4,
      title: '黑暗面「万能摸至指定色」连续翻牌',
      detail:
        '在黑暗面打出「万能摸至指定色」并指定粉/青/橙/紫之一后，受罚下家必须从摸牌堆连续抽牌收入手牌，直到抽出一张在黑暗面下等于该指定颜色的牌为止（中途抽到的万能牌不算命中，仍须继续抽），随后跳过该下家回合！',
    },
    {
      step: 5,
      title: '公开手牌背面（拟真模式）开关说明',
      detail:
        '线下玩实体双面 UNO 时，你的激活面朝向自己，背面则朝向所有对手。本项目的「公开手牌背面」房规默认关闭（完全保密）；房主开启后将还原真实桌游博弈——所有人可观察对手手牌背面露出的颜色小色块，预判自己打出 Flip 后会不会帮对手凑齐好牌（服务端严格剥离当前激活面与卡牌 ID，杜绝作弊）。',
    },
  ],
  specialCards: [
    {
      id: 'flip_light_flip',
      title: '光明面 · FLIP 翻转牌',
      side: 'light',
      categoryBadge: '光明面',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '光明面 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '打出后全场弃牌堆、摸牌堆与所有玩家手牌立即由光明面翻转至黑暗面（粉/青/橙/紫四色体系），并以该牌背面的颜色作为新激活色。',
      previewCard: makePreviewCard({
        id: 'rb_flip_light_flip',
        color: 'yellow',
        value: 'flip',
        score: 20,
        actionTags: ['action', 'flip'],
      }),
    },
    {
      id: 'flip_light_draw1',
      title: '光明面 · 罚摸一张 (+1)',
      side: 'light',
      categoryBadge: '光明面',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '光明面 8 张（每色 2 张）',
      totalCount: 8,
      score: 10,
      scoreLabel: '10 分',
      description: '光明面基础罚牌：令下家从摸牌堆摸 1 张牌，并跳过下家本回合。',
      previewCard: makePreviewCard({
        id: 'rb_flip_draw1',
        color: 'green',
        value: 'draw1',
        score: 10,
        actionTags: ['action', 'draw'],
      }),
    },
    {
      id: 'flip_light_wild_draw2',
      title: '光明面 · 万能 +2 (Wild Draw 2)',
      side: 'light',
      categoryBadge: '光明面万能',
      colorLabel: '光明面四色万能',
      countLabel: '光明面 4 张',
      totalCount: 4,
      score: 50,
      scoreLabel: '50 分',
      description: '指定光明面新激活颜色（红/黄/绿/蓝），并令下家罚摸 2 张牌且跳过其回合。',
      previewCard: makePreviewCard({
        id: 'rb_flip_wild_draw2',
        color: 'wild',
        value: 'wild_draw2',
        score: 50,
        actionTags: ['wild', 'draw', 'choose_color'],
      }),
    },
    {
      id: 'flip_dark_flip',
      title: '黑暗面 · FLIP 翻转牌',
      side: 'dark',
      categoryBadge: '黑暗面',
      colorLabel: '粉 / 青 / 橙 / 紫',
      countLabel: '黑暗面 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '在黑暗面打出后，全场所有手牌与牌堆立即翻转回光明面，是逃离黑暗面重火力压制的关键开关。',
      previewCard: makePreviewCard({
        id: 'rb_flip_dark_flip',
        color: 'teal',
        value: 'flip',
        score: 20,
        side: 'dark',
        actionTags: ['action', 'flip'],
      }),
    },
    {
      id: 'flip_dark_draw5',
      title: '黑暗面 · 罚摸五张 (+5)',
      side: 'dark',
      categoryBadge: '黑暗面重罚',
      colorLabel: '粉 / 青 / 橙 / 紫',
      countLabel: '黑暗面 8 张（每色 2 张）',
      totalCount: 8,
      score: 20,
      scoreLabel: '20 分',
      description: '黑暗面高压有色罚牌：直接令下家一口气摸 5 张牌，并跳过其出牌回合！',
      previewCard: makePreviewCard({
        id: 'rb_flip_draw5',
        color: 'pink',
        value: 'draw5',
        score: 20,
        side: 'dark',
        actionTags: ['action', 'draw'],
      }),
    },
    {
      id: 'flip_dark_skip_everyone',
      title: '黑暗面 · 跳过全员 (Skip Everyone)',
      side: 'dark',
      categoryBadge: '黑暗面连动',
      colorLabel: '粉 / 青 / 橙 / 紫',
      countLabel: '黑暗面 8 张（每色 2 张）',
      totalCount: 8,
      score: 30,
      scoreLabel: '30 分',
      description: '直接跳过场上所有其他玩家一整圈，出牌者本人立即再获得一个完整出牌回合，适合剩 2 张牌时一键斩杀清手！',
      previewCard: makePreviewCard({
        id: 'rb_flip_skip_all',
        color: 'orange',
        value: 'skip_everyone',
        score: 30,
        side: 'dark',
        actionTags: ['action', 'skip', 'skip_everyone'],
      }),
    },
    {
      id: 'flip_dark_wild_draw_color',
      title: '黑暗面 · 万能摸至指定色 (Wild Draw Color)',
      side: 'dark',
      categoryBadge: '黑暗面终极牌',
      colorLabel: '黑暗面四色万能',
      countLabel: '黑暗面 4 张',
      totalCount: 4,
      score: 60,
      scoreLabel: '60 分',
      description:
        '由出牌者指定粉、青、橙、紫中任一颜色，受罚下家必须从摸牌堆连续翻牌收入手牌，直到抽到一张该指定暗面颜色的有色牌为止（抽到万能牌不算命中），随后跳过下家回合！',
      previewCard: makePreviewCard({
        id: 'rb_flip_wdc',
        color: 'wild',
        value: 'wild_draw_color',
        score: 60,
        side: 'dark',
        actionTags: ['wild', 'draw', 'choose_color', 'draw_until_color'],
      }),
    },
    {
      id: 'flip_common_action',
      title: '明 / 暗双面通用 · 跳过 / 反转 / 变色万能',
      side: 'dark',
      categoryBadge: '明暗共有',
      colorLabel: '对应面四色 / 万能',
      countLabel: '明面跳过 8 张 · 双面反转各 8 张 · 双面变色各 4 张',
      totalCount: 28,
      score: 40,
      scoreLabel: '跳过/反转 20 分 · 变色 40 分',
      description: '光明面配备常规跳过（暗面升级为跳过全员）；明暗两面均配备反转牌（双人局等效跳过）与不附带罚牌的基础变色万能牌（在黑暗面选粉/青/橙/紫）。',
      previewCard: makePreviewCard({
        id: 'rb_flip_dark_wild',
        color: 'purple',
        value: 'reverse',
        score: 20,
        side: 'dark',
        actionTags: ['action', 'reverse'],
      }),
    },
  ],
  houseRules: [
    {
      key: 'revealBackFace',
      title: '公开手牌背面（拟真模式）',
      defaultLabel: '默认关闭',
      description:
        '开启后还原实体双面纸牌体验：其他玩家可看到你手牌朝外的「非激活背面」颜色标记，借此判断何时打出 Flip 最有利；服务端严密裁剪激活面与卡牌 ID，确保公平无透视。',
    },
    ...COMMON_FLOW_HOUSE_RULES,
  ],
};

/** 3. UNO Show 'Em No Mercy 毫不留情版 (168 张) */
const NO_MERCY_RULEBOOK: ModRulebook = {
  modId: 'no-mercy',
  modName: "UNO Show 'Em No Mercy 毫不留情版",
  badge: '高压淘汰变体',
  deckCount: 168,
  deckTag: '168 张无情高压牌库',
  summary: '史上最凶残官方变体：25 张爆牌直接淘汰出局、+2/+4/+6/+10 递增叠牌、7 指定换牌、0 全员轮换与夺命颜色轮盘！',
  deckComposition:
    '共 168 张：红/黄/绿/蓝四色 0~9 每色各 2 张（80 张，含 0 轮换与 7 换牌）；跳过 / 反转 / 同色全弃每色各 3 张（36 张）；+2 / 有色 +4 / 跳过全员每色各 2 张（24 张）；28 张万能牌全无普通温和变色牌——含万能颜色轮盘 8 张、万能反转 +4 共 8 张、万能 +6 共 6 张、万能 +10 共 6 张！',
  winCondition:
    '满足任一条件立即获胜：① 率先清空自己全部手牌；② 其他所有对手均因手牌达到慈悲上限爆牌淘汰，你成为场上最后 1 名幸存者！',
  coreMechanics: [
    {
      step: 1,
      title: '慈悲铁律 (Mercy Rule)：满 25 张直接爆牌淘汰',
      detail:
        '在任何时刻，只要某位玩家的手牌数量达到或超过 25 张（房规可调 20 / 25 / 30 张），该玩家当场爆牌淘汰出局！其全部手牌会立即洗回摸牌堆以维持牌库充沛，后续回合自动跳过已淘汰座位；若场上打到仅剩最后 1 名未淘汰玩家，该幸存者直接获胜。',
    },
    {
      step: 2,
      title: '+2 / +4 / +6 / +10 同级或更高等级递增叠牌',
      detail:
        '当桌面存在待结算罚牌栈时，受罚玩家无需匹配颜色，可打出「罚牌等级 ≥ 当前门槛等级」的任意罚牌继续累加并转嫁给下家（等级顺序：+2 → 有色 +4 / 万能反转 +4 → 万能 +6 → 万能 +10）。严禁用低等级罚牌拦截高等级罚牌（例如面对 +4 绝不能叠 +2）；无牌可叠时点击摸牌堆一次吞下全部累计罚牌并跳过回合。',
    },
    {
      step: 3,
      title: '万能反转 +4（双人局与多人局要诀）',
      detail:
        '打出后指定新激活颜色，先反转出牌方向，再向新方向的下家施加 +4 罚牌栈（下家可用 ≥ +4 续叠）。多人局中可把上家甩来的罚牌精准反杀回去；注意在双人单挑（或仅剩 2 名幸存者）时：官方实体双人规则中反转等效跳过自己会导致 +4 矛头指回自己（需自己继续叠牌或吃罚），联机双人局中对手一旦叠回同级/高级罚牌矛头也会立刻砸回自己，握牌接近爆牌线时务必谨慎！',
    },
    {
      step: 4,
      title: '同色全弃 (Discard All) 与跳过全员 (Skip Everyone)',
      detail:
        '打出「同色全弃」可瞬间将手牌里所有与该颜色相同的其他卡牌一次性全部弃入弃牌堆（若借此弃空手牌则直接获胜；若弃到仅剩 1 张需注意喊 UNO）。打出「跳过全员」则直接冻结所有其他对手一圈，自己立刻继续出下一张牌！',
    },
    {
      step: 5,
      title: '数字 7 指定换牌 & 数字 0 全员方向轮换',
      detail:
        '打出任意颜色的数字「7」时，必须指定一名未淘汰的在场对手，与其完整互换整副手牌（手牌快满 25 张时打出一张 7 即可瞬间把爆牌危机甩给手牌最少的对手！）。打出任意颜色的数字「0」时，所有未淘汰玩家按当前顺/逆时针方向同时将整副手牌传给下家。特别规则：若 7 或 0 作为你手中最后一张尾牌打出，直接判定清空手牌获胜，不再触发换牌！',
    },
    {
      step: 6,
      title: '万能颜色轮盘 (Wild Color Roulette)',
      detail:
        '不可叠加的赌命王牌！打出后由「受罚下家」自己盲选红、黄、绿、蓝中的一种颜色，系统随即从摸牌堆连续翻牌并全部塞入该下家手牌，直到翻出一张所选颜色的有色牌才停手（中途翻出的任何万能牌均不算命中，一并收入手牌），随后跳过下家回合！',
    },
  ],
  specialCards: [
    {
      id: 'nm_wild_draw10',
      title: '万能 +10 (Wild Draw 10)',
      side: 'light',
      categoryBadge: '最高阶无情牌',
      colorLabel: '四色万能',
      countLabel: '共 6 张',
      totalCount: 6,
      score: 80,
      scoreLabel: '80 分',
      description: '指定新颜色并向罚牌池注入 +10 张巨额惩罚（门槛升至 +10 级，下家唯有再掏出一张万能 +10 才能续叠，否则大概率逼近 25 张爆牌线）。',
      previewCard: makePreviewCard({
        id: 'rb_nm_wd10',
        color: 'wild',
        value: 'wild_draw10',
        score: 80,
        actionTags: ['wild', 'draw', 'stackable', 'choose_color'],
      }),
    },
    {
      id: 'nm_wild_draw6',
      title: '万能 +6 (Wild Draw 6)',
      side: 'light',
      categoryBadge: '无情万能牌',
      colorLabel: '四色万能',
      countLabel: '共 6 张',
      totalCount: 6,
      score: 60,
      scoreLabel: '60 分',
      description: '指定新颜色并累加 +6 张罚牌（门槛升至 +6 级，仅可用另一张万能 +6 或万能 +10 继续叠加）。',
      previewCard: makePreviewCard({
        id: 'rb_nm_wd6',
        color: 'wild',
        value: 'wild_draw6',
        score: 60,
        actionTags: ['wild', 'draw', 'stackable', 'choose_color'],
      }),
    },
    {
      id: 'nm_wild_reverse_draw4',
      title: '万能反转 +4 (Wild Reverse Draw 4)',
      side: 'light',
      categoryBadge: '反杀万能牌',
      colorLabel: '四色万能',
      countLabel: '共 8 张',
      totalCount: 8,
      score: 50,
      scoreLabel: '50 分',
      description:
        '指定新颜色，先反转出牌方向，再将 +4（或叠加后的累计罚牌池）推给反转后的新下家；可接在 +2 或 +4 罚牌链上实现逆向反杀（双人局使用需提防反转回传矛头指回自己）。',
      previewCard: makePreviewCard({
        id: 'rb_nm_wrd4',
        color: 'wild',
        value: 'wild_reverse_draw4',
        score: 50,
        actionTags: ['wild', 'draw', 'stackable', 'reverse', 'choose_color'],
      }),
    },
    {
      id: 'nm_wild_roulette',
      title: '万能颜色轮盘 (Wild Color Roulette)',
      side: 'light',
      categoryBadge: '盲选轮盘牌',
      colorLabel: '四色万能',
      countLabel: '共 8 张',
      totalCount: 8,
      score: 50,
      scoreLabel: '50 分',
      description:
        '打出后由受罚下家盲选红/黄/绿/蓝一色，从牌堆连续翻牌全数收入下家手牌，直到翻出该指定色有色牌为止（任何万能牌均不算命中），随后跳过下家回合。',
      previewCard: makePreviewCard({
        id: 'rb_nm_roulette',
        color: 'wild',
        value: 'wild_color_roulette',
        score: 50,
        actionTags: ['wild', 'roulette'],
      }),
    },
    {
      id: 'nm_colored_draw4',
      title: '有色 +4 (Draw 4) & 有色 +2',
      side: 'light',
      categoryBadge: '有色递增罚牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '有色 +4 共 8 张 · +2 共 8 张',
      totalCount: 16,
      score: 40,
      scoreLabel: '+4 为 40 分 · +2 为 20 分',
      description: '无需虚张声势质疑！有色 +4 按颜色或同符号即可直接打出，也可无视颜色叠在 +2 或 +4 罚牌链上，门槛为 +4 级。',
      previewCard: makePreviewCard({
        id: 'rb_nm_draw4',
        color: 'red',
        value: 'draw4',
        score: 40,
        actionTags: ['action', 'draw', 'stackable'],
      }),
    },
    {
      id: 'nm_discard_all',
      title: '同色全弃 (Discard All)',
      side: 'light',
      categoryBadge: '清手神牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '共 12 张（每色 3 张）',
      totalCount: 12,
      score: 30,
      scoreLabel: '30 分',
      description: '打出后将手牌里所有与该牌同颜色的其他牌一次性全部弃置！可瞬间摆脱爆牌危机，甚至一键清空全部同色余牌直接获胜。',
      previewCard: makePreviewCard({
        id: 'rb_nm_discard_all',
        color: 'blue',
        value: 'discard_all',
        score: 30,
        actionTags: ['action', 'discard_all'],
      }),
    },
    {
      id: 'nm_skip_everyone',
      title: '跳过全员 (Skip Everyone)',
      side: 'light',
      categoryBadge: '连动功能牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '共 8 张（每色 2 张）',
      totalCount: 8,
      score: 30,
      scoreLabel: '30 分',
      description: '跳过其他所有未淘汰玩家一整轮，自己立刻再出一张牌，可配合同色全弃或高阶罚牌打出致命连招。',
      previewCard: makePreviewCard({
        id: 'rb_nm_skip_all',
        color: 'green',
        value: 'skip_everyone',
        score: 30,
        actionTags: ['action', 'skip', 'skip_everyone'],
      }),
    },
    {
      id: 'nm_seven_zero',
      title: '数字 7（指定换牌） & 数字 0（全员轮换）',
      side: 'light',
      categoryBadge: '特殊数字牌',
      colorLabel: '红 / 黄 / 绿 / 蓝',
      countLabel: '7 共 8 张 · 0 共 8 张（每色各 2 张）',
      totalCount: 16,
      score: 7,
      scoreLabel: '7 分 / 0 分',
      description:
        '打出 7 必须指定一名存活对手完整互换手牌；打出 0 令所有存活玩家按当前出牌方向同时将手牌传给下家。若作为最后一张尾牌打出则直接获胜，不执行换牌。',
      previewCard: makePreviewCard({
        id: 'rb_nm_seven',
        color: 'yellow',
        value: '7',
        score: 7,
        actionTags: ['number', 'swap'],
      }),
    },
  ],
  houseRules: [
    {
      key: 'mercyLimit',
      title: '慈悲爆牌淘汰线 (Mercy Limit)',
      defaultLabel: '默认 25 张',
      description:
        '房主可在大厅设定 20 张（刺激快局）、25 张（官方标准）或 30 张（耐压局）；手牌数 ≥ 该阈值立即爆牌淘汰并将手牌洗回牌堆。',
    },
    {
      key: 'allowStacking',
      title: '允许 +2 / +4 / +6 / +10 递增叠牌',
      defaultLabel: '默认开启',
      description:
        '开启后受罚玩家可用同级或更高等级罚牌继续累加传递；关闭后任何罚牌均由受罚者直接领走并跳过回合。',
    },
    ...COMMON_FLOW_HOUSE_RULES,
  ],
};

/** 4. 超级巨星（无敌星）联名示范版 (112 张 = 108 底牌 + 4 无敌星) */
const SUPERSTAR_COLLAB_RULEBOOK: ModRulebook = {
  modId: 'uno-collab-superstar',
  modName: 'UNO 联名示范 · 无敌星版',
  badge: '联名扩展',
  deckCount: 112,
  deckTag: '112 张（108 底牌 + 4 张联名牌）',
  summary: '经典 108 张标准牌库融入 4 张【⭐ 无敌星万能牌】，面对 +2/+4 叠牌轰炸可一键反转方向将全部罚牌原路弹回上家！',
  deckComposition:
    '共 112 张：完整包含 UNO 经典版 108 张标准底牌（红/黄/绿/蓝 0~9、跳过、反转、+2、变色万能、王牌 +4），额外注入 4 张专属【⭐ 无敌星万能牌】。',
  winCondition:
    '率先清空手牌的玩家获胜；多局积分赛制下【无敌星万能牌】单张计 50 分，其余卡牌与经典版一致。',
  coreMechanics: [
    {
      step: 1,
      title: '108 底牌 + 4 张无敌星构成',
      detail:
        '基础出牌匹配、双人局反转等效跳过、王牌 +4 虚张声势质疑（抓中罚 4 张 / 误判罚 6 张）以及剩 1 张喊 UNO 规则均与 UNO 经典版 100% 一致；开局翻底牌若翻到无敌星会自动重洗。',
    },
    {
      step: 2,
      title: '无敌星绝地反弹累计罚牌池',
      detail:
        '当你被上家打出的 +2 或王牌 +4（包括多层叠加后的 +6、+8、+12 等累计罚牌池）锁定时，无需持有 +2/+4，可直接打出【⭐ 无敌星万能牌】！',
    },
    {
      step: 3,
      title: '调转方向 + 重新定色双重压制',
      detail:
        '在有罚牌池时打出无敌星，系统立即反转全场出牌方向，并将当前待结算罚牌池一分不减地反向弹回给刚出罚牌的上家，同时由你指定接下来的桌面激活颜色；若平时无罚牌时打出，则作为强力万能定色牌推进回合。',
    },
  ],
  specialCards: [
    {
      id: 'superstar_card',
      title: '⭐ 无敌星万能牌 (Super Star)',
      side: 'light',
      categoryBadge: '联名专属',
      colorLabel: '四色万能',
      countLabel: '共 4 张',
      totalCount: 4,
      score: 50,
      scoreLabel: '50 分',
      description:
        '可在任意常规回合或被 +2 / +4 累计罚牌池锁定时直接打出：选定接下来的激活颜色；若桌面存在待结算罚牌池，立即反转出牌方向并将全部罚牌反弹给上家！',
      previewCard: makePreviewCard({
        id: 'rb_collab_superstar',
        color: 'wild',
        value: 'collab_super_star',
        score: 50,
        actionTags: ['wild', 'choose_color', 'stackable', 'tag_reflect'],
      }),
    },
    ...CLASSIC_RULEBOOK.specialCards,
  ],
  houseRules: [...CLASSIC_STACK_AND_CHALLENGE_RULES, ...COMMON_FLOW_HOUSE_RULES],
};

function computeSpecialCardGeneratedCount(tmpl: CollabSpecialCardTemplate): number {
  return tmpl.color === 'each_color' ? tmpl.count * 4 : tmpl.count;
}

function formatCollabCardCountLabel(tmpl: CollabSpecialCardTemplate): string {
  if (tmpl.color === 'each_color') {
    return `共 ${tmpl.count * 4} 张（四色各 ${tmpl.count} 张）`;
  }
  return `共 ${tmpl.count} 张`;
}

function buildPreviewCardFromTemplate(
  modId: string,
  tmpl: CollabSpecialCardTemplate,
  index: number
): Card {
  const previewColor: CardColor =
    tmpl.color === 'each_color' ? 'red' : tmpl.color;
  return makePreviewCard({
    id: `rb_${modId}_${index}`,
    color: previewColor,
    value: tmpl.value as CardValue,
    score: tmpl.score,
    actionTags:
      previewColor === 'wild' ? ['wild', 'choose_color'] : ['action', 'tag_collab'],
    title: tmpl.title,
    badgeIcon: tmpl.badgeIcon,
    skillDescription: tmpl.skillDescription,
    assetKey: tmpl.assetKey,
  });
}

/**
 * 联名规则包自动说明书生成器：
 * 任何通过 defineCollabMod() 注册到 COLLAB_MOD_REGISTRY 的联名包无需手写说明书，
 * 自动读取 108 基础底牌 + 特殊牌张数、名称、简介及每张 specialCards 的标题、颜色、张数、分值与技能说明。
 */
export function buildRulebookFromCollabSpec(spec: CollabModSpec): ModRulebook {
  const baseCount = 108;
  const extraCount = spec.specialCards.reduce(
    (sum, item) => sum + computeSpecialCardGeneratedCount(item),
    0
  );
  const totalDeckCount = baseCount + extraCount;

  const specialBreakdown = spec.specialCards
    .map((item) => `${item.badgeIcon ? `${item.badgeIcon} ` : ''}「${item.title}」${ computeSpecialCardGeneratedCount(item) } 张`)
    .join('、');

  const collabCardEntries: RulebookCardEntry[] = spec.specialCards.map((tmpl, idx) => {
    const generatedCount = computeSpecialCardGeneratedCount(tmpl);
    return {
      id: `${spec.id}_${tmpl.value}`,
      title: `${tmpl.badgeIcon ? `${tmpl.badgeIcon} ` : ''}${tmpl.title}`,
      side: 'light',
      categoryBadge: '联名专属',
      colorLabel: COLOR_CN_LABELS[tmpl.color] ?? String(tmpl.color),
      countLabel: formatCollabCardCountLabel(tmpl),
      totalCount: generatedCount,
      score: tmpl.score,
      scoreLabel: `${tmpl.score} 分`,
      description: tmpl.skillDescription,
      previewCard: buildPreviewCardFromTemplate(spec.id, tmpl, idx),
    };
  });

  const mechanics: RulebookMechanicStep[] = [
    {
      step: 1,
      title: `牌库构成：108 张经典底牌 + ${extraCount} 张联名专属牌`,
      detail: `本联名包总计 ${totalDeckCount} 张牌：在完整保留 UNO 经典版 108 张标准牌库（匹配规则、+2/+4 叠牌、王牌 +4 质疑、剩 1 张喊 UNO）的基础上，额外加入 ${
        specialBreakdown || `${extraCount} 张专属主题卡牌`
      }。开局翻底牌若抽到联名技能牌将自动重洗。`,
    },
  ];

  if (spec.id === 'collab-starlight') {
    mechanics.push(
      {
        step: 2,
        title: '星穹护盾：层数充能与自动免罚抵消',
        detail:
          '打出【🛡️ 星穹护盾】万能牌可指定接下来的激活颜色，并为自己充能 +1 层星穹护盾（支持多层叠加，玩家席位实时显示 🛡️×N 徽章）。当你即将承受罚牌（包括 +2 / +4 累计罚牌池、+4 质疑失败罚牌或引力决斗落败罚摸 3 张）时，系统自动消耗 1 层护盾完全免疫抵消本次罚抽！',
      },
      {
        step: 3,
        title: '引力决斗：最小单张手牌点数比拼',
        detail:
          '打出【⚔️ 引力决斗】万能牌指定新激活颜色后，与在场对手（默认挑选手牌最少的存活对手，或指定目标）展开单张最小分值比拼（数字牌 0~9 按面值计分、功能牌 20 分、万能/联名牌 50 分；若打出后手中已无余牌则战力视为 99）：若发起者手中最小单张分值 ≥ 对手（含平局），对手落败罚摸 3 张牌；反之发起者遭反噬罚摸 3 张牌！',
      }
    );
  } else {
    spec.specialCards.forEach((tmpl, idx) => {
      mechanics.push({
        step: idx + 2,
        title: `联名技能 · ${tmpl.title}`,
        detail: `${tmpl.skillDescription}${
          tmpl.needsColorChoice ?? tmpl.color === 'wild'
            ? '（打出时可重新指定桌面激活颜色）'
            : ''
        }${tmpl.needsTargetOpponent ? '（结算时与目标在场对手交互结算）' : ''}`,
      });
    });

    if (spec.onBeforePenaltyDraw) {
      mechanics.push({
        step: mechanics.length + 1,
        title: '专属罚牌护盾 / 拦截机制',
        detail:
          '本联名包启用了受罚摸牌前拦截钩子：满足联名状态条件（如持有护盾或减伤层数）时，系统将在结算罚牌前自动触发抵消或减免并播报战况日志。',
      });
    }
  }

  return {
    modId: spec.id,
    modName: spec.name,
    badge: spec.theme.badgeLabel || '联名扩展',
    deckCount: totalDeckCount,
    deckTag: `${totalDeckCount} 张（108 底牌 + ${extraCount} 张联名牌）`,
    summary: spec.description,
    deckComposition: `共 ${totalDeckCount} 张：标准 UNO 经典 108 张底牌 + ${
      specialBreakdown || `${extraCount} 张联名特殊牌`
    }。`,
    winCondition:
      '率先出完手中最后一张牌的玩家赢得本局；多局积分赛制下联名特殊牌按各自牌面分值计入赢家得分。',
    coreMechanics: mechanics,
    specialCards: [...collabCardEntries, ...CLASSIC_RULEBOOK.specialCards],
    houseRules: [...CLASSIC_STACK_AND_CHALLENGE_RULES, ...COMMON_FLOW_HOUSE_RULES],
  };
}

const BUILTIN_RULEBOOK_MAP: Record<string, ModRulebook> = {
  classic: CLASSIC_RULEBOOK,
  flip: FLIP_RULEBOOK,
  'no-mercy': NO_MERCY_RULEBOOK,
  'uno-collab-superstar': SUPERSTAR_COLLAB_RULEBOOK,
};

/**
 * 按 modId 查询对应的规则说明书：
 * 1. 优先匹配内置官方模式与无敌星示范包（兼容旧别名如 uno-classic）；
 * 2. 自动从 COLLAB_MOD_REGISTRY 查找联名包并调用 buildRulebookFromCollabSpec 动态生成。
 */
export function getRulebookByModId(modId: string): ModRulebook | undefined {
  const normalized = RULEBOOK_MOD_ALIASES[modId] ?? modId;
  if (BUILTIN_RULEBOOK_MAP[normalized]) {
    return BUILTIN_RULEBOOK_MAP[normalized];
  }
  const collabSpec = getCollabModById(normalized);
  if (collabSpec) {
    return buildRulebookFromCollabSpec(collabSpec);
  }
  return undefined;
}

/**
 * 按 ACTIVE_MODS 注册顺序返回当前全部已解锁玩法的规则说明书（包含动态注册进 COLLAB_MOD_REGISTRY 的所有新联名包）。
 */
export function listAllRulebooks(): ModRulebook[] {
  const seen = new Set<string>();
  const list: ModRulebook[] = [];

  for (const mod of ACTIVE_MODS) {
    const rb = getRulebookByModId(mod.modId);
    if (rb && !seen.has(rb.modId)) {
      seen.add(rb.modId);
      list.push(rb);
    }
  }

  for (const spec of COLLAB_MOD_REGISTRY) {
    if (!seen.has(spec.id)) {
      seen.add(spec.id);
      list.push(buildRulebookFromCollabSpec(spec));
    }
  }

  return list;
}
