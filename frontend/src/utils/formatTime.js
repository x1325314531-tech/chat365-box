/**
 * 更健壮的时间格式化函数
 * @param {any} date - 任何可被 Date 解析的值
 * @param {string} format - 格式，默认 YYYY-MM-DD HH:mm:ss
 * @returns {string} 格式化后的时间
 */
 export function formatDateTime(date, format = 'YYYY-MM-DD HH:mm:ss') {
  if (!date) return '';
  
  try {
    const d = new Date(date);
    
    // 验证日期是否有效
    if (isNaN(d.getTime())) {
      console.warn('无效的日期:', date);
      return '';
    }
    
    const pad = (n) => n.toString().padStart(2, '0');
    
    const replacements = {
      'YYYY': d.getFullYear(),
      'MM': pad(d.getMonth() + 1),
      'DD': pad(d.getDate()),
      'HH': pad(d.getHours()),
      'mm': pad(d.getMinutes()),
      'ss': pad(d.getSeconds()),
      'hh': pad(d.getHours() % 12 || 12), // 12小时制
      'A': d.getHours() < 12 ? 'AM' : 'PM',
    };
    
    return format.replace(/YYYY|MM|DD|HH|hh|mm|ss|A/g, match => replacements[match]);
  } catch (error) {
    console.error('格式化日期时出错:', error, date);
    return '';
  }
}

// 转换为 ISO 8601 格式（YYYY-MM-DDTHH:mm:ss）
 export function    formatToISO (date)  {
        const d = new Date(date)
        const pad = n => n.toString().padStart(2, '0')
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
      }
//判断时间是今天
 export function isToday(dateString) {
    const inputDate = new Date(dateString);
    const today = new Date();
    const isToday =inputDate.getFullYear() === today.getFullYear() &&
           inputDate.getMonth() === today.getMonth() &&
           inputDate.getDate() === today.getDate();
           console.log('是否今天', isToday);
           
    return  isToday
}
/**
 * IM 聊天时间人性化格式化输出
 * @param {number | string | Date} msgTime 消息的时间
 * @param {boolean} isChatRoom 是否是对话框内部使用（true带具体时分，false用于列表极简显示）
 * @param {number | string | Date} [baseTime] 基准时间，默认当前时间
 */
export function formatChatTime(msgTime, isChatRoom = false, baseTime = Date.now()) {
    if (!msgTime) return '';
    
    const normalizeDateInput = (value) => {
        if (typeof value === 'string') return value.replace(/-/g, '/');
        return value;
    };
    const dTarget = new Date(normalizeDateInput(msgTime));
    const dBase = new Date(normalizeDateInput(baseTime));
    
    if (isNaN(dTarget.getTime()) || isNaN(dBase.getTime())) return '';

    // 基础时分提取
    const hour = String(dTarget.getHours()).padStart(2, '0');
    const minute = String(dTarget.getMinutes()).padStart(2, '0');
    const timeStr = `${hour}:${minute}`;

    // 获取时间段前缀（凌晨/上午/下午/晚上）
    const getPeriod = (h) => {
        const hrs = parseInt(h, 10);
        if (hrs >= 0 && hrs < 6) return '凌晨 ';
        if (hrs >= 6 && hrs < 12) return '上午 ';
        if (hrs >= 12 && hrs < 13) return '中午 ';
        if (hrs >= 13 && hrs < 18) return '下午 ';
        return '晚上 ';
    };
    const detailedTime = getPeriod(hour) + timeStr;

    // 将时分秒清零，纯粹按天计算自然日差值
    const baseDateZero = new Date(dBase.getFullYear(), dBase.getMonth(), dBase.getDate()).getTime();
    const targetDateZero = new Date(dTarget.getFullYear(), dTarget.getMonth(), dTarget.getDate()).getTime();
    
    const dayDiff = Math.floor((baseDateZero - targetDateZero) / (24 * 60 * 60 * 1000));

    // 1. 当天 (今天)
    if (dayDiff === 0) {
        return timeStr; 
    }

    // 2. 昨天
    if (dayDiff === 1) {
        return isChatRoom ? `昨天 ${timeStr}` : '昨天';
    }

    // 3. 7天内 (显示星期几)
    if (dayDiff > 1 && dayDiff < 7) {
        const weeks = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
        const weekStr = weeks[dTarget.getDay()];
        return isChatRoom ? `${weekStr} ${timeStr}` : weekStr;
    }

    // 4. 今年内
    if (dBase.getFullYear() === dTarget.getFullYear()) {
        const md = `${dTarget.getMonth() + 1}月${dTarget.getDate()}日`;
        return isChatRoom ? `${md} ${timeStr}` : md;
    }

    // 5. 跨年
    const ymd = `${dTarget.getFullYear()}年${dTarget.getMonth() + 1}月${dTarget.getDate()}日`;
    return isChatRoom ? `${ymd} ${timeStr}` : ymd;
}

  
