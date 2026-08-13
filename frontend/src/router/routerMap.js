const constantRouterMap = [
  {
    path: '/login',
    name: 'LoginIndex',
    component: () => import('@/views/login/Index.vue')
  },
  {
    path: '/',
    redirect: { name: 'LoginIndex' } // 根路径重定向到 /login
  },
  {
    path: '/home',
    component: () => import('@/views/home/Index.vue'),
    children: [
      {
        path: '',
        name: 'HomeIndex',
        component: () => import('@/views/platform/HomePage.vue')
      },
      {
        path: 'whatsapp',
        name: 'WhatsApp',
        component: () => import('@/views/platform/WhatsApp.vue')
      },
        {
        path: 'facebook',
        name: 'faceBook',
        component: () => import('@/views/platform/FaceBook.vue')
      },
      {
        path: 'fans',
        name: 'FansList',
        component: () => import('@/views/platform/FansList.vue')
      },
        {
        path: 'dashboard',
        name: 'dashboardFans',
        component: () => import('@/views/dashboard/fans/index.vue')
      },
      {
        path: 'zalo',
        name: 'Zalo',
        component: () => import('@/views/platform/Zalo.vue')
      },
      {
        path: 'telegram',
        name: 'Telegram',
        component: () => import('@/views/platform/Telegram.vue')
      },
      {
        path: 'x',
        name: 'X',
        component: () => import('@/views/platform/X.vue')
      },
      {
        path: 'browser',
        name: 'Browser',
        component: () => import('@/views/platform/Browser.vue')
      },
      {
        path: 'telegramK',
        name: 'TelegramK',
        component: () => import('@/views/platform/TelegramK.vue')
      },
       {
        path: 'tiktok',
        name: 'TikTok',
        component: () => import('@/views/platform/TikTok.vue')
      },
        {
        path: 'messenger',
        name: 'messenger',
        component: () => import('@/views/platform/Messenger.vue')
      },
      {
        path:'instagram',
        name:'instagram',
        component:() => import('@/views/platform/Instagram.vue')
      },
      {
        path:'line',
        name:'line',
        component:() => import('@/views/platform/Line.vue')
      },
      {
        path: 'settings',
        name: 'SettingsIndex',
        component: () => import('@/views/settings/TranslateSettings.vue')
      },
      {
        path: 'file-transfer',
        name: 'FileTransfer',
        component: () => import('@/views/settings/components/FileTransfer.vue')
      },
      {
        path: 'partitions-clone',
        name: 'PartitionsClone',
        component: () => import('@/views/settings/components/partitionsClone.vue')
      },
      {
        path: 'livechat',
        name: 'LiveChat',
        component: () => import('@/views/liveChat/imService.vue')
      },
      {
        path: 'groupchat',
        name: 'GroupChat',
        component: () => import('@/views/groupChat/groupChat.vue')
      }
    ]
  }
];

export default constantRouterMap;
