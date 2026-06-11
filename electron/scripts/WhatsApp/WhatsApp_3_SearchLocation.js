// ====================== 【可配置】 ======================
const MAX_AUTO_CLICK = 3; // 最多自动点击几次
const DELAY_MS = 1000;    // 延时多少毫秒
// =======================================================

let drawerRightObserver = null;

// 绑定自动点击逻辑
function bindAutoClick() {
  // 获取所有列表项
  const items = document.querySelectorAll('div[role="listitem"][data-testid]');
  
  items.forEach(item => {
    const target = item?.firstElementChild?.firstElementChild;
    if (!target) return;

    // 防止重复绑定
    if (target._bound) return;
    target._bound = true;

    target.addEventListener('click', () => {
      // 初始化计数
      target._clickCount ??= 0;

      // 达到上限 → 重置为0，方便下次使用
      if (target._clickCount >= MAX_AUTO_CLICK) {
        target._clickCount = 0;
        return;
      }

      // 延时自动点击自己
      setTimeout(() => {
        target._clickCount++;
        target.click();
      }, DELAY_MS);
    });
  });
}

function startListener() {
  if (drawerRightObserver) {
    console.log('drawer-right already observed, skip');
    return;
  }

  // 监听页面动态变化（列表新增/删除都能识别）
  const drawerRight = document.querySelector('div[data-testid="drawer-right"]');
  if (!drawerRight) {
    console.warn('drawer-right not found, skip observer');
    return;
  }

  const observer = new MutationObserver(() => {
    bindAutoClick();
  });
  observer.observe(drawerRight, {
    childList: true,
    subtree: true
  });
  drawerRightObserver = observer;
}

function bindSearchLocationClick() {
  document.addEventListener('click', e => {
    const btn = document.querySelector('div#main')?.querySelectorAll('button')[1];    
    if (!btn || !btn.contains(e.target)) {
      return;
    }

    console.log('...搜索按钮被点击...');
    startListener();
    // 如需拦截原事件，取消下面注释
    // e.preventDefault();
    // e.stopPropagation();
  });
}

function startAfterPageLoad() {
  setTimeout(bindSearchLocationClick, 3000); 
}

if (document.readyState === 'complete') {
  startAfterPageLoad();
} else {
  window.addEventListener('load', startAfterPageLoad, { once: true });
}
