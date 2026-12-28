import type { UnifiedTrack } from '../types/music';

export type TrackLanguage = '国语' | '粤语' | '英语' | '日语' | '韩语' | '纯音乐';
export type TrackGenre =
  | '流行'
  | '说唱'
  | '摇滚'
  | '民谣'
  | '古风'
  | '电音/DJ'
  | 'Live现场'
  | '影视OST'
  | '轻音乐';

const CANTONESE_ARTISTS = new Set([
  '陈奕迅', '张学友', 'beyond', '黄家驹', '张国荣', '谭咏麟', '陈慧娴', '容祖儿',
  '杨千嬅', '谢霆锋', '李克勤', '古巨基', '林子祥', '梅艳芳', '林忆莲', '许冠杰',
  '草蜢', '郑秀文', '卫兰', '陈百强', '侧田', '林峯', '张敬轩', '周柏豪', '卢冠廷',
  '叶倩文', '关淑怡', '林家谦', 'mc张天赋', '洪卓立', '吴雨霏', '连诗雅', '谢安琪',
  '郑中基', '许志安', '陈小春', '苏永康', '梁汉文', '黎明', '郭富城', '刘德华',
  'twins', '蔡卓妍', '钟欣潼', '关智斌', '泳儿', '卢巧音', '陈慧琳', '梁咏琪',
]);

const RAP_ARTISTS = new Set([
  'gai', 'gai周延', '马思唯', '法老', '艾热', '盛宇', '杨和苏', '谢帝', 'mc hotdog',
  '热狗', '顽童mj116', '瘦子e.so', 'knowknow', 'capper', '王以太', '弹壳', '乃万',
  '满舒克', 'tizzy t', 'tt', 'jony j', '小鬼', '王琳凯', '姜云升', '沙一汀', '早安',
  'eminem', 'drake', 'kanye west', 'kendrick lamar', 'travis scott', 'post malone',
  'jay-z', 'snoop dogg', '50 cent', 'nicki minaj', 'cardi b', 'juice wrld', 'xxxtentacion',
]);

const ROCK_ARTISTS = new Set([
  'beyond', '五月天', '新裤子', '痛仰', '痛仰乐队', '万能青年旅店', '草东没有派对',
  '逃跑计划', '黑豹乐队', '唐朝乐队', '崔健', '许巍', '汪峰', '伍佰', '伍佰 & china blue',
  '告五人', '落日飞车', '二手玫瑰', '刺猬', '达达乐队', '回春丹', '棱镜', '旅行团乐队',
  'linkin park', 'queen', 'coldplay', 'nirvana', 'imagine dragons', 'one republic',
  'maroon 5', 'green day', 'bon jovi', 'guns n\' roses', 'ac/dc', 'oasis', 'radiohead',
]);

const FOLK_ARTISTS = new Set([
  '赵雷', '陈粒', '房东的猫', '好妹妹', '宋冬野', '马頔', '朴树', '李健', '老狼',
  '毛不易', '焦迈奇', '郭顶', '谢春花', '鹿先森乐队', '丢火车', '柳爽', '隔壁老樊',
  '花粥', '陈鸿宇', '程璧', '尧十三', '万晓利', '张玮玮', '徐秉龙', '颜人中',
]);

const GUFENG_ARTISTS = new Set([
  '许嵩', '河图', '银临', '双笙', '等什么君', '音频怪物', '排骨教主', '李玉刚',
  '霍尊', '萧忆情', '董贞', '小曲儿', '奇然', '沈谧仁', '司南', '玄觞', '慕寒',
  '五音jw', 'winky诗', '封茗囧菌', '伦桑', '晃儿', '重小烟', 'hita', '小爱的妈',
]);

/**
 * Splits combined artist names (e.g. "周杰伦 / 费玉清", "A、B", "A feat. B") into clean individual names.
 */
export function extractTrackArtists(artistStr: string): string[] {
  const raw = String(artistStr || '').trim();
  if (!raw || raw === '未知歌手') return [];
  const parts = raw
    .split(/\s*(?:\/|、|，|,|&|\bfeat\.?\b|\bft\.?\b|×)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '未知歌手');
  return Array.from(new Set(parts));
}

export function detectTrackLanguage(track: UnifiedTrack): TrackLanguage {
  const title = String(track.title || '');
  const artist = String(track.artist || '');
  const album = String(track.album || '');
  const combined = `${title} ${album}`;

  if (/(?:纯音乐|伴奏|钢琴版|钢琴曲|轻音乐|演奏版|instrumental|inst\.|piano\s*ver|bgm)/i.test(combined)) {
    return '纯音乐';
  }
  if (/[\uac00-\ud7af]/.test(title) || /[\uac00-\ud7af]/.test(artist)) {
    return '韩语';
  }
  if (/[\u3040-\u30ff]/.test(title) || /[\u3040-\u30ff]/.test(artist)) {
    return '日语';
  }

  const hasCjk = /[\u4e00-\u9fff]/.test(title);
  if (hasCjk) {
    if (/(?:国语|普通话|mandarin)/i.test(combined)) return '国语';
    if (/(?:粤语|粵語|cantonese|[嘅喺咗啲佢咁唔係冇嚟])/i.test(combined)) return '粤语';
    const artists = extractTrackArtists(artist);
    for (const a of artists) {
      if (CANTONESE_ARTISTS.has(a.toLowerCase())) return '粤语';
    }
    return '国语';
  }

  if (/[A-Za-z]/.test(title)) {
    return '英语';
  }
  return '国语';
}

export function detectTrackGenre(track: UnifiedTrack): TrackGenre {
  const title = String(track.title || '');
  const artist = String(track.artist || '');
  const album = String(track.album || '');
  const combined = `${title} ${album}`;
  const artists = extractTrackArtists(artist).map((a) => a.toLowerCase());

  if (/(?:live|现场|演唱会|音乐节|unplugged|concert)/i.test(combined)) {
    return 'Live现场';
  }
  if (/(?:ost|主题曲|片尾曲|片头曲|插曲|推广曲|原声带|原声|电视剧|电影|动画|动漫|游戏)/i.test(combined)) {
    return '影视OST';
  }
  if (/(?:纯音乐|钢琴|伴奏|轻音乐|睡眠|助眠|白噪音|instrumental|piano|lo-?fi|acoustic)/i.test(combined)) {
    return '轻音乐';
  }
  if (/(?:dj|remix|电音|慢摇|蹦迪|串烧|edm|club|mix|electronic|house|trance|dubstep)/i.test(combined)) {
    return '电音/DJ';
  }
  if (
    /(?:rap|说唱|嘻哈|hip-?hop|cypher|freestyle|trap|drill|beat)/i.test(combined) ||
    artists.some((a) => RAP_ARTISTS.has(a))
  ) {
    return '说唱';
  }
  if (
    /(?:摇滚|rock|metal|punk|重金属|朋克)/i.test(combined) ||
    artists.some((a) => ROCK_ARTISTS.has(a))
  ) {
    return '摇滚';
  }
  if (
    /(?:民谣|folk|吉他弹唱)/i.test(combined) ||
    artists.some((a) => FOLK_ARTISTS.has(a))
  ) {
    return '民谣';
  }
  if (
    /(?:古风|国风|戏腔|京剧|昆曲|江湖|长安|江南|琵琶|唢呐)/i.test(combined) ||
    artists.some((a) => GUFENG_ARTISTS.has(a))
  ) {
    return '古风';
  }
  return '流行';
}
