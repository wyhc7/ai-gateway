import { createApp } from 'vue'
import { ElLoading, ElMessage } from 'element-plus'
import 'element-plus/es/components/loading/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './assets/main.css'
import './styles.css'
import App from './App.vue'
import router from './router.js'
import { useTheme } from './theme.js'

// 主题必须在挂载前定好，否则首帧会闪
useTheme().initTheme()

const app = createApp(App)
app.directive('loading', ElLoading.directive)

// 全局错误兜底：任何一个组件在渲染/生命周期里抛错，Vue 默认只打 console，
// 用户看到的是「点了一下没反应」或白屏，且不知道该反馈什么。
// 这里统一弹一条提示，同时保留 console.error 方便排查。
app.config.errorHandler = (err, _instance, info) => {
  ElMessage.error((err && (err.message || String(err))) || '页面出错了，请刷新重试')
  console.error('[全局错误]', info, err)
}

// 未被 await 的 Promise 拒绝（如某个 async 事件处理里抛错）也兜一层，
// 否则会静默失败，用户完全无感。
window.addEventListener('unhandledrejection', (e) => {
  const reason = e?.reason
  ElMessage.error((reason && (reason.message || String(reason))) || '操作失败，请重试')
  console.error('[未处理的 Promise 拒绝]', reason)
})

app.use(router)
app.mount('#app')
