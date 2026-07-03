import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/dist/locale/zh-cn.mjs';
import 'element-plus/dist/index.css';
import '../assets/global.less';
import '../assets/font/iconfont.css';
import components from '../components/global';
import i18n from '../i18n';
import { setupErrorHandler } from '@/utils/errorHandler';
import PerformanceMonitor from '@/views/settings/components/PerformanceMonitor.vue';

const loadingNode = document.getElementById('loadingPage');
if (loadingNode) {
  loadingNode.remove();
}

const app = createApp(PerformanceMonitor);
setupErrorHandler(app);

for (const i in components) {
  app.component(i, components[i]);
}

app.use(i18n);
app.use(ElementPlus, { locale: zhCn });
app.mount('#app');
