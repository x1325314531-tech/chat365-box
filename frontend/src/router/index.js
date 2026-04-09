import { createRouter, createWebHashHistory } from 'vue-router'
import routerMap from './routerMap'

const Router = createRouter({
  // Hash 模式勿传 `./` BASE_URL，否则在 Vite base: './' 下可能出现无法匹配路由、页面空白
  history: createWebHashHistory(),
  routes: routerMap,
})

// 与旧版一致：未匹配路由回到登录页；根路径由 routerMap redirect 到 /login
Router.beforeEach((to, _from, next) => {
  if (to.matched.length === 0) {
    next({ path: '/login', replace: true })
    return
  }
  next()
})

export default Router
