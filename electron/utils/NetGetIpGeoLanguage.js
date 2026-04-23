const countryLanguageMap = {
    // ————————————————————————
    // 亚洲
    // ————————————————————————
    // 中国
    CN: 'zh-CN',
    'China': 'zh-CN',
    '中国': 'zh-CN',
  
    // 香港
    HK: 'zh-HK',
    'Hong Kong': 'zh-HK',
    '香港': 'zh-HK',
  
    // 澳门
    MO: 'zh-MO',
    'Macao': 'zh-MO',
    '澳门': 'zh-MO',
  
    // 台湾
    TW: 'zh-TW',
    'Taiwan': 'zh-TW',
    '台湾': 'zh-TW',
  
    // 新加坡
    SG: 'zh-SG',
    'Singapore': 'zh-SG',
    '新加坡': 'zh-SG',
  
    // 日本
    JP: 'ja-JP',
    'Japan': 'ja-JP',
    '日本': 'ja-JP',
  
    // 韩国
    KR: 'ko-KR',
    'Korea, Republic of': 'ko-KR',
    'South Korea': 'ko-KR',
    '韩国': 'ko-KR',
  
    // 朝鲜
    KP: 'ko-KP',
    'Korea, Democratic People\'s Republic of': 'ko-KP',
    'North Korea': 'ko-KP',
    '朝鲜': 'ko-KP',
  
    // 泰国
    TH: 'th-TH',
    'Thailand': 'th-TH',
    '泰国': 'th-TH',
  
    // 越南
    VN: 'vi-VN',
    'Vietnam': 'vi-VN',
    '越南': 'vi-VN',
  
    // 马来西亚
    MY: 'ms-MY',
    'Malaysia': 'ms-MY',
    '马来西亚': 'ms-MY',
  
    // 印度尼西亚
    ID: 'id-ID',
    'Indonesia': 'id-ID',
    '印度尼西亚': 'id-ID',
  
    // 菲律宾
    PH: 'en-PH',
    'Philippines': 'en-PH',
    '菲律宾': 'en-PH',
  
    // 印度
    IN: 'en-IN',
    'India': 'en-IN',
    '印度': 'en-IN',
  
    // 巴基斯坦
    PK: 'ur-PK',
    'Pakistan': 'ur-PK',
    '巴基斯坦': 'ur-PK',
  
    // 孟加拉国
    BD: 'bn-BD',
    'Bangladesh': 'bn-BD',
    '孟加拉国': 'bn-BD',
  
    // 斯里兰卡
    LK: 'si-LK',
    'Sri Lanka': 'si-LK',
    '斯里兰卡': 'si-LK',
  
    // 尼泊尔
    NP: 'ne-NP',
    'Nepal': 'ne-NP',
    '尼泊尔': 'ne-NP',
  
    // 不丹
    BT: 'dz-BT',
    'Bhutan': 'dz-BT',
    '不丹': 'dz-BT',
  
    // 马尔代夫
    MV: 'dv-MV',
    'Maldives': 'dv-MV',
    '马尔代夫': 'dv-MV',
  
    // 文莱
    BN: 'ms-BN',
    'Brunei Darussalam': 'ms-BN',
    '文莱': 'ms-BN',
  
    // 柬埔寨
    KH: 'km-KH',
    'Cambodia': 'km-KH',
    '柬埔寨': 'km-KH',
  
    // 老挝
    LA: 'lo-LA',
    'Lao People\'s Democratic Republic': 'lo-LA',
    'Laos': 'lo-LA',
    '老挝': 'lo-LA',
  
    // 缅甸
    MM: 'my-MM',
    'Myanmar': 'my-MM',
    '缅甸': 'my-MM',
  
    // 东帝汶
    TL: 'pt-TL',
    'Timor-Leste': 'pt-TL',
    '东帝汶': 'pt-TL',
  
    // 蒙古
    MN: 'mn-MN',
    'Mongolia': 'mn-MN',
    '蒙古': 'mn-MN',
  
    // 哈萨克斯坦
    KZ: 'kk-KZ',
    'Kazakhstan': 'kk-KZ',
    '哈萨克斯坦': 'kk-KZ',
  
    // 吉尔吉斯斯坦
    KG: 'ky-KG',
    'Kyrgyzstan': 'ky-KG',
    '吉尔吉斯斯坦': 'ky-KG',
  
    // 塔吉克斯坦
    TJ: 'tg-TJ',
    'Tajikistan': 'tg-TJ',
    '塔吉克斯坦': 'tg-TJ',
  
    // 乌兹别克斯坦
    UZ: 'uz-UZ',
    'Uzbekistan': 'uz-UZ',
    '乌兹别克斯坦': 'uz-UZ',
  
    // 土库曼斯坦
    TM: 'tk-TM',
    'Turkmenistan': 'tk-TM',
    '土库曼斯坦': 'tk-TM',
  
    // 阿富汗
    AF: 'ps-AF',
    'Afghanistan': 'ps-AF',
    '阿富汗': 'ps-AF',
  
    // 伊朗
    IR: 'fa-IR',
    'Iran, Islamic Republic of': 'fa-IR',
    'Iran': 'fa-IR',
    '伊朗': 'fa-IR',
  
    // 伊拉克
    IQ: 'ar-IQ',
    'Iraq': 'ar-IQ',
    '伊拉克': 'ar-IQ',
  
    // 沙特阿拉伯
    SA: 'ar-SA',
    'Saudi Arabia': 'ar-SA',
    '沙特阿拉伯': 'ar-SA',
  
    // 阿联酋
    AE: 'ar-AE',
    'United Arab Emirates': 'ar-AE',
    '阿联酋': 'ar-AE',
  
    // 科威特
    KW: 'ar-KW',
    'Kuwait': 'ar-KW',
    '科威特': 'ar-KW',
  
    // 卡塔尔
    QA: 'ar-QA',
    'Qatar': 'ar-QA',
    '卡塔尔': 'ar-QA',
  
    // 巴林
    BH: 'ar-BH',
    'Bahrain': 'ar-BH',
    '巴林': 'ar-BH',
  
    // 阿曼
    OM: 'ar-OM',
    'Oman': 'ar-OM',
    '阿曼': 'ar-OM',
  
    // 也门
    YE: 'ar-YE',
    'Yemen': 'ar-YE',
    '也门': 'ar-YE',
  
    // 叙利亚
    SY: 'ar-SY',
    'Syrian Arab Republic': 'ar-SY',
    'Syria': 'ar-SY',
    '叙利亚': 'ar-SY',
  
    // 黎巴嫩
    LB: 'ar-LB',
    'Lebanon': 'ar-LB',
    '黎巴嫩': 'ar-LB',
  
    // 约旦
    JO: 'ar-JO',
    'Jordan': 'ar-JO',
    '约旦': 'ar-JO',
  
    // 巴勒斯坦
    PS: 'ar-PS',
    'Palestine, State of': 'ar-PS',
    '巴勒斯坦': 'ar-PS',
  
    // 以色列
    IL: 'he-IL',
    'Israel': 'he-IL',
    '以色列': 'he-IL',
  
    // 土耳其
    TR: 'tr-TR',
    'Turkey': 'tr-TR',
    '土耳其': 'tr-TR',
  
    // 塞浦路斯
    CY: 'el-CY',
    'Cyprus': 'el-CY',
    '塞浦路斯': 'el-CY',
  
    // 格鲁吉亚
    GE: 'ka-GE',
    'Georgia': 'ka-GE',
    '格鲁吉亚': 'ka-GE',
  
    // 亚美尼亚
    AM: 'hy-AM',
    'Armenia': 'hy-AM',
    '亚美尼亚': 'hy-AM',
  
    // 阿塞拜疆
    AZ: 'az-AZ',
    'Azerbaijan': 'az-AZ',
    '阿塞拜疆': 'az-AZ',
  
    // ————————————————————————
    // 欧洲
    // ————————————————————————
    // 英国
    GB: 'en-GB',
    'United Kingdom': 'en-GB',
    'Great Britain': 'en-GB',
    '英国': 'en-GB',
  
    // 爱尔兰
    IE: 'en-IE',
    'Ireland': 'en-IE',
    '爱尔兰': 'en-IE',
  
    // 法国
    FR: 'fr-FR',
    'France': 'fr-FR',
    '法国': 'fr-FR',
  
    // 德国
    DE: 'de-DE',
    'Germany': 'de-DE',
    '德国': 'de-DE',
  
    // 意大利
    IT: 'it-IT',
    'Italy': 'it-IT',
    '意大利': 'it-IT',
  
    // 西班牙
    ES: 'es-ES',
    'Spain': 'es-ES',
    '西班牙': 'es-ES',
  
    // 葡萄牙
    PT: 'pt-PT',
    'Portugal': 'pt-PT',
    '葡萄牙': 'pt-PT',
  
    // 荷兰
    NL: 'nl-NL',
    'Netherlands': 'nl-NL',
    '荷兰': 'nl-NL',
  
    // 比利时
    BE: 'nl-BE',
    'Belgium': 'nl-BE',
    '比利时': 'nl-BE',
  
    // 卢森堡
    LU: 'lb-LU',
    'Luxembourg': 'lb-LU',
    '卢森堡': 'lb-LU',
  
    // 瑞士
    CH: 'de-CH',
    'Switzerland': 'de-CH',
    '瑞士': 'de-CH',
  
    // 奥地利
    AT: 'de-AT',
    'Austria': 'de-AT',
    '奥地利': 'de-AT',
  
    // 希腊
    GR: 'el-GR',
    'Greece': 'el-GR',
    '希腊': 'el-GR',
  
    // 芬兰
    FI: 'fi-FI',
    'Finland': 'fi-FI',
    '芬兰': 'fi-FI',
  
    // 瑞典
    SE: 'sv-SE',
    'Sweden': 'sv-SE',
    '瑞典': 'sv-SE',
  
    // 挪威
    NO: 'no-NO',
    'Norway': 'no-NO',
    '挪威': 'no-NO',
  
    // 丹麦
    DK: 'da-DK',
    'Denmark': 'da-DK',
    '丹麦': 'da-DK',
  
    // 冰岛
    IS: 'is-IS',
    'Iceland': 'is-IS',
    '冰岛': 'is-IS',
  
    // 波兰
    PL: 'pl-PL',
    'Poland': 'pl-PL',
    '波兰': 'pl-PL',
  
    // 捷克
    CZ: 'cs-CZ',
    'Czech Republic': 'cs-CZ',
    'Czechia': 'cs-CZ',
    '捷克': 'cs-CZ',
  
    // 斯洛伐克
    SK: 'sk-SK',
    'Slovakia': 'sk-SK',
    '斯洛伐克': 'sk-SK',
  
    // 匈牙利
    HU: 'hu-HU',
    'Hungary': 'hu-HU',
    '匈牙利': 'hu-HU',
  
    // 罗马尼亚
    RO: 'ro-RO',
    'Romania': 'ro-RO',
    '罗马尼亚': 'ro-RO',
  
    // 保加利亚
    BG: 'bg-BG',
    'Bulgaria': 'bg-BG',
    '保加利亚': 'bg-BG',
  
    // 塞尔维亚
    RS: 'sr-RS',
    'Serbia': 'sr-RS',
    '塞尔维亚': 'sr-RS',
  
    // 黑山
    ME: 'sr-ME',
    'Montenegro': 'sr-ME',
    '黑山': 'sr-ME',
  
    // 克罗地亚
    HR: 'hr-HR',
    'Croatia': 'hr-HR',
    '克罗地亚': 'hr-HR',
  
    // 斯洛文尼亚
    SI: 'sl-SI',
    'Slovenia': 'sl-SI',
    '斯洛文尼亚': 'sl-SI',
  
    // 波黑
    BA: 'bs-BA',
    'Bosnia and Herzegovina': 'bs-BA',
    '波黑': 'bs-BA',
  
    // 北马其顿
    MK: 'mk-MK',
    'North Macedonia': 'mk-MK',
    '北马其顿': 'mk-MK',
  
    // 阿尔巴尼亚
    AL: 'sq-AL',
    'Albania': 'sq-AL',
    '阿尔巴尼亚': 'sq-AL',
  
    // 立陶宛
    LT: 'lt-LT',
    'Lithuania': 'lt-LT',
    '立陶宛': 'lt-LT',
  
    // 拉脱维亚
    LV: 'lv-LV',
    'Latvia': 'lv-LV',
    '拉脱维亚': 'lv-LV',
  
    // 爱沙尼亚
    EE: 'et-EE',
    'Estonia': 'et-EE',
    '爱沙尼亚': 'et-EE',
  
    // 摩尔多瓦
    MD: 'ro-MD',
    'Moldova, Republic of': 'ro-MD',
    '摩尔多瓦': 'ro-MD',
  
    // 白俄罗斯
    BY: 'be-BY',
    'Belarus': 'be-BY',
    '白俄罗斯': 'be-BY',
  
    // 俄罗斯
    RU: 'ru-RU',
    'Russian Federation': 'ru-RU',
    'Russia': 'ru-RU',
    '俄罗斯': 'ru-RU',
  
    // 乌克兰
    UA: 'uk-UA',
    'Ukraine': 'uk-UA',
    '乌克兰': 'uk-UA',
  
    // ————————————————————————
    // 北美洲
    // ————————————————————————
    // 美国
    US: 'en-US',
    'United States': 'en-US',
    'United States of America': 'en-US',
    'America': 'en-US',
    'USA': 'en-US',
    '美国': 'en-US',
  
    // 加拿大
    CA: 'en-CA',
    'Canada': 'en-CA',
    '加拿大': 'en-CA',
  
    // 墨西哥
    MX: 'es-MX',
    'Mexico': 'es-MX',
    '墨西哥': 'es-MX',
  
    // 古巴
    CU: 'es-CU',
    'Cuba': 'es-CU',
    '古巴': 'es-CU',
  
    // 海地
    HT: 'ht-HT',
    'Haiti': 'ht-HT',
    '海地': 'ht-HT',
  
    // 多米尼加
    DO: 'es-DO',
    'Dominican Republic': 'es-DO',
    '多米尼加': 'es-DO',
  
    // 牙买加
    JM: 'en-JM',
    'Jamaica': 'en-JM',
    '牙买加': 'en-JM',
  
    // 哥斯达黎加
    CR: 'es-CR',
    'Costa Rica': 'es-CR',
    '哥斯达黎加': 'es-CR',
  
    // 巴拿马
    PA: 'es-PA',
    'Panama': 'es-PA',
    '巴拿马': 'es-PA',
  
    // 危地马拉
    GT: 'es-GT',
    'Guatemala': 'es-GT',
    '危地马拉': 'es-GT',
  
    // 伯利兹
    BZ: 'en-BZ',
    'Belize': 'en-BZ',
    '伯利兹': 'en-BZ',
  
    // 萨尔瓦多
    SV: 'es-SV',
    'El Salvador': 'es-SV',
    '萨尔瓦多': 'es-SV',
  
    // 洪都拉斯
    HN: 'es-HN',
    'Honduras': 'es-HN',
    '洪都拉斯': 'es-HN',
  
    // 尼加拉瓜
    NI: 'es-NI',
    'Nicaragua': 'es-NI',
    '尼加拉瓜': 'es-NI',
  
    // ————————————————————————
    // 南美洲
    // ————————————————————————
    // 巴西
    BR: 'pt-BR',
    'Brazil': 'pt-BR',
    '巴西': 'pt-BR',
  
    // 阿根廷
    AR: 'es-AR',
    'Argentina': 'es-AR',
    '阿根廷': 'es-AR',
  
    // 智利
    CL: 'es-CL',
    'Chile': 'es-CL',
    '智利': 'es-CL',
  
    // 秘鲁
    PE: 'es-PE',
    'Peru': 'es-PE',
    '秘鲁': 'es-PE',
  
    // 哥伦比亚
    CO: 'es-CO',
    'Colombia': 'es-CO',
    '哥伦比亚': 'es-CO',
  
    // 委内瑞拉
    VE: 'es-VE',
    'Venezuela, Bolivarian Republic of': 'es-VE',
    'Venezuela': 'es-VE',
    '委内瑞拉': 'es-VE',
  
    // 厄瓜多尔
    EC: 'es-EC',
    'Ecuador': 'es-EC',
    '厄瓜多尔': 'es-EC',
  
    // 玻利维亚
    BO: 'es-BO',
    'Bolivia, Plurinational State of': 'es-BO',
    'Bolivia': 'es-BO',
    '玻利维亚': 'es-BO',
  
    // 巴拉圭
    PY: 'es-PY',
    'Paraguay': 'es-PY',
    '巴拉圭': 'es-PY',
  
    // 乌拉圭
    UY: 'es-UY',
    'Uruguay': 'es-UY',
    '乌拉圭': 'es-UY',
  
    // 圭亚那
    GY: 'en-GY',
    'Guyana': 'en-GY',
    '圭亚那': 'en-GY',
  
    // 苏里南
    SR: 'nl-SR',
    'Suriname': 'nl-SR',
    '苏里南': 'nl-SR',
  
    // ————————————————————————
    // 非洲
    // ————————————————————————
    // 南非
    ZA: 'en-ZA',
    'South Africa': 'en-ZA',
    '南非': 'en-ZA',
  
    // 尼日利亚
    NG: 'en-NG',
    'Nigeria': 'en-NG',
    '尼日利亚': 'en-NG',
  
    // 埃及
    EG: 'ar-EG',
    'Egypt': 'ar-EG',
    '埃及': 'ar-EG',
  
    // 摩洛哥
    MA: 'ar-MA',
    'Morocco': 'ar-MA',
    '摩洛哥': 'ar-MA',
  
    // 阿尔及利亚
    DZ: 'ar-DZ',
    'Algeria': 'ar-DZ',
    '阿尔及利亚': 'ar-DZ',
  
    // 突尼斯
    TN: 'ar-TN',
    'Tunisia': 'ar-TN',
    '突尼斯': 'ar-TN',
  
    // 肯尼亚
    KE: 'en-KE',
    'Kenya': 'en-KE',
    '肯尼亚': 'en-KE',
  
    // 加纳
    GH: 'en-GH',
    'Ghana': 'en-GH',
    '加纳': 'en-GH',
  
    // 坦桑尼亚
    TZ: 'en-TZ',
    'Tanzania, United Republic of': 'en-TZ',
    'Tanzania': 'en-TZ',
    '坦桑尼亚': 'en-TZ',
  
    // 乌干达
    UG: 'en-UG',
    'Uganda': 'en-UG',
    '乌干达': 'en-UG',
  
    // 赞比亚
    ZM: 'en-ZM',
    'Zambia': 'en-ZM',
    '赞比亚': 'en-ZM',
  
    // 津巴布韦
    ZW: 'en-ZW',
    'Zimbabwe': 'en-ZW',
    '津巴布韦': 'en-ZW',
  
    // 埃塞俄比亚
    ET: 'am-ET',
    'Ethiopia': 'am-ET',
    '埃塞俄比亚': 'am-ET',
  
    // ————————————————————————
    // 大洋洲
    // ————————————————————————
    // 澳大利亚
    AU: 'en-AU',
    'Australia': 'en-AU',
    '澳大利亚': 'en-AU',
  
    // 新西兰
    NZ: 'en-NZ',
    'New Zealand': 'en-NZ',
    '新西兰': 'en-NZ',
  
    // 巴布亚新几内亚
    PG: 'en-PG',
    'Papua New Guinea': 'en-PG',
    '巴布亚新几内亚': 'en-PG',
  
    // 斐济
    FJ: 'en-FJ',
    'Fiji': 'en-FJ',
    '斐济': 'en-FJ',
  
    // 萨摩亚
    WS: 'sm-WS',
    'Samoa': 'sm-WS',
    '萨摩亚': 'sm-WS',
  
    // 汤加
    TO: 'to-TO',
    'Tonga': 'to-TO',
    '汤加': 'to-TO'
}
  
// 统一调用方法
function getLanguageByCountry(country) {
    // 空值直接返回默认
    if (!country) return 'en-US';

    const raw = country.toString().trim();
    // 与映射表 key 完全一致时直接命中（避免先 toLowerCase 导致无法匹配 'United States' 等）
    if (countryLanguageMap[raw]) return countryLanguageMap[raw];

    const str = raw.toLowerCase();

    // 先精确匹配（最快）
    if (countryLanguageMap[str]) return countryLanguageMap[str];
    if (countryLanguageMap[str.toUpperCase()]) return countryLanguageMap[str.toUpperCase()];
  
    // 模糊匹配逻辑
    const entries = Object.entries(countryLanguageMap);

    // 1. 包含匹配：比如 'states' 能匹配 United States
    const hit = entries.find(([key]) => {
        const k = key.toLowerCase();
        return k.includes(str) || str.includes(k);
    });

    if (hit) return hit[1];

    // 2. 常用别名兜底（解决各种简写；locale 与映射表统一为 region 大写）
    const aliasMap = {
        us: 'en-US',
        usa: 'en-US',
        america: 'en-US',
        'u.s.a': 'en-US',
        uk: 'en-GB',
        britain: 'en-GB',
        england: 'en-GB',
        prc: 'zh-CN',
        china: 'zh-CN',
        hk: 'zh-HK',
        tw: 'zh-TW',
        macao: 'zh-MO',
        macau: 'zh-MO',
        korea: 'ko-KR',
        southkorea: 'ko-KR',
        japan: 'ja-JP',
        jp: 'ja-JP',
        germany: 'de-DE',
        de: 'de-DE',
        france: 'fr-FR',
        fr: 'fr-FR',
        russia: 'ru-RU',
        ru: 'ru-RU',
    };

    if (aliasMap[str]) return aliasMap[str];

    // 实在找不到，兜底
    return 'en-US';
}

module.exports = {
    getLanguageByCountry,
};