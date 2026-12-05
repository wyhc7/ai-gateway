import { ElMessage } from 'element-plus'

const ADMIN_KEY_STORAGE = 'admin-key'
const SESSION_STORAGE = 'gateway-session'

export function getAdminKey() {
  return localStorage.getItem(ADMIN_KEY_STORAGE) || ''
}

export function setAdminKey(key) {
  localStorage.setItem(ADMIN_KEY_STORAGE, key)
}

export function clearAdminKey() {
  localStorage.removeItem(ADMIN_KEY_STORAGE)
}

export function getSessionToken() {
  return localStorage.getItem(SESSION_STORAGE) || ''
}

export function setSessionToken(token) {
  localStorage.setItem(SESSION_STORAGE, token)
}

export function clearSessionToken() {
  localStorage.removeItem(SESSION_STORAGE)
}

// 会话令牌优先；没有令牌时回落到老的管理密钥通道。
// 后者必须留着：部署脚本、CI 冒烟测试、文档里的 curl 全是 X-Admin-Key，
// 而且它也是「忘了账号密码」时唯一的恢复入口。
function authHeaders() {
  const token = getSessionToken()
  if (token) return { 'X-Session-Token': token }
  const key = getAdminKey()
  return key ? { 'X-Admin-Key': key } : {}
}

function notifyUnauthorized() {
  window.dispatchEvent(new CustomEvent('gateway-unauthorized'))
}

// skipAuth：登录/初始化这类端点本身就会返回 401（密码错、管理密钥错），
// 那是表单要显示的错误，不该触发「会话过期请重新登录」的全局弹窗。
async function request(url, options = {}) {
  const { skipAuth = false, ...fetchOptions } = options
  const resp = await fetch(url, {
    ...fetchOptions,
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(fetchOptions.headers || {}) }
  })
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`
    try {
      const data = await resp.json()
      detail = data?.error?.message || data?.error || detail
    } catch {
      /* ignore */
    }
    if (resp.status === 401 && !skipAuth) notifyUnauthorized()
    const err = new Error(detail)
    err.status = resp.status
    throw err
  }
  return resp.json()
}

export const api = {
  // 账号与会话
  authStatus: () => request('/api/auth/status', { skipAuth: true }),
  authSetup: (data) => request('/api/auth/setup', { method: 'POST', body: JSON.stringify(data), skipAuth: true }),
  authLogin: (data) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(data), skipAuth: true }),
  authMe: () => request('/api/auth/me', { skipAuth: true }),
  authChangePassword: (data) => request('/api/auth/password', { method: 'POST', body: JSON.stringify(data), skipAuth: true }),
  authLogout: () => request('/api/auth/logout', { method: 'POST', skipAuth: true }),
  // 自助注册：服务端还有两道闸（config.registration.enabled + 每 IP 每小时 5 个）
  authRegister: (data) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(data), skipAuth: true }),
  // 登录页据此决定要不要显示「注册」入口，所以必须匿名可读
  authRegistration: () => request('/api/auth/registration', { skipAuth: true }),
  setRegistration: (enabled) => request('/api/accounts/registration', { method: 'POST', body: JSON.stringify({ enabled }) }),

  // 账号管理（仅管理员）
  getAccounts: () => request('/api/accounts'),
  // 可分配模型全集：账号编辑框的「可用模型」候选就来自这里
  getModelCatalog: () => request('/api/accounts/model-catalog'),
  createAccount: (data) => request('/api/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id, data) => request(`/api/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAccount: (id) => request(`/api/accounts/${id}`, { method: 'DELETE' }),
  resetAccountPassword: (id, password) =>
    request(`/api/accounts/${id}/password`, { method: 'POST', body: JSON.stringify({ new_password: password }) }),
  // 余额充值 / 扣减（管理员），amount 用「元」为单位
  adjustAccountBalance: (id, data) =>
    request(`/api/accounts/${id}/balance`, { method: 'POST', body: JSON.stringify(data) }),

  // 用户仪表盘：只读自己的余额/密钥/流水 + 自助密钥管理
  getUserDashboard: () => request('/api/user/dashboard'),
  getUserLedger: () => request('/api/user/ledger'),
  createUserKey: (data) => request('/api/user/key', { method: 'POST', body: JSON.stringify(data || {}) }),
  rotateUserKey: (id) => request(`/api/user/key/${id}/rotate`, { method: 'POST' }),
  deleteUserKey: (id) => request(`/api/user/key/${id}`, { method: 'DELETE' }),

  getStatus: () => request('/api/status'),
  getGateway: () => request('/api/gateway'),
  getTemplates: () => request('/api/templates'),
  getSubscriptionPlans: () => request('/api/subscriptions/plans'),
  getProviders: () => request('/api/providers'),
  createProvider: (data) => request('/api/providers', { method: 'POST', body: JSON.stringify(data) }),
  updateProvider: (id, data) => request(`/api/providers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProvider: (id) => request(`/api/providers/${id}`, { method: 'DELETE' }),
  previewModels: (data) => request('/api/providers/preview-models', { method: 'POST', body: JSON.stringify(data) }),
  refreshModels: (id) => request(`/api/providers/${id}/models/refresh`, { method: 'POST' }),
  addKey: (id, data) => request(`/api/providers/${id}/keys`, { method: 'POST', body: JSON.stringify(data) }),
  // WorkBuddy 登录态 JSON 批量导入：按域名分流到国内版/国际版平台，同 uid 去重更新
  importWorkbuddyJson: (data) => request('/api/providers/import-workbuddy-json', { method: 'POST', body: JSON.stringify(data) }),
  updateKey: (id, keyId, data) => request(`/api/providers/${id}/keys/${keyId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteKey: (id, keyId) => request(`/api/providers/${id}/keys/${keyId}`, { method: 'DELETE' }),
  resetKey: (id, keyId) => request(`/api/providers/${id}/keys/${keyId}/reset`, { method: 'POST' }),
  exportProviders: async () => {
    const resp = await fetch('/api/providers/export', { headers: authHeaders() })
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`
      try {
        const data = await resp.json()
        msg = data?.error?.message || msg
      } catch { /* ignore */ }
      if (resp.status === 401) notifyUnauthorized()
      throw new Error(msg)
    }
    return resp.blob()
  },
  // 导入兼容两种请求体：老格式是裸数组，新格式是含 providers + 账号池的对象。
  // 参数分开传是为了让调用方读文件时能自己决定放不放账号池进去。
  importProviders: (data, accounts = null, accountProviderId = '') => {
    const body = Array.isArray(data) && !accounts?.length && !accountProviderId
      ? data
      : {
          providers: Array.isArray(data) ? data : [],
          ...(accounts?.length
            ? { chatgpt_accounts: { provider_id: accountProviderId, items: accounts } }
            : {})
        }
    return request('/api/providers/import', { method: 'POST', body: JSON.stringify(body) })
  },
  getLogs: (query = '') => request(`/api/logs${query ? `?${query}` : ''}`),

  // 访问密钥（发给客户端的 Key，可限定可用模型）
  getApiKeys: () => request('/api/keys'),
  createApiKey: (data) => request('/api/keys', { method: 'POST', body: JSON.stringify(data) }),
  updateApiKey: (id, data) => request(`/api/keys/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteApiKey: (id) => request(`/api/keys/${id}`, { method: 'DELETE' }),
  rotateApiKey: (id) => request(`/api/keys/${id}/rotate`, { method: 'POST' }),
  resetApiKeyUsage: (id) => request(`/api/keys/${id}/reset-usage`, { method: 'POST' }),

  // Grok 订阅账号（OAuth 设备码授权）
  startGrokDevice: (data) => request('/api/oauth/grok/device/start', { method: 'POST', body: JSON.stringify(data || {}) }),
  pollGrokDevice: (sessionId) => request(`/api/oauth/grok/device/${sessionId}/poll`, { method: 'POST' }),
  cancelGrokDevice: (sessionId) => request(`/api/oauth/grok/device/${sessionId}`, { method: 'DELETE' }),
  refreshGrokAccount: (providerId, keyId) => request(`/api/oauth/grok/accounts/${providerId}/${keyId}/refresh`, { method: 'POST' }),
  // Codex 订阅账号（ChatGPT Plus/Pro 的设备码授权）
  startCodexDevice: (data) => request('/api/oauth/codex/device/start', { method: 'POST', body: JSON.stringify(data || {}) }),
  pollCodexDevice: (sessionId) => request(`/api/oauth/codex/device/${sessionId}/poll`, { method: 'POST' }),
  startWorkbuddyLogin: (data) => request('/api/oauth/workbuddy/login/start', { method: 'POST', body: JSON.stringify(data || {}) }),
  pollWorkbuddyLogin: (state) => request(`/api/oauth/workbuddy/login/${encodeURIComponent(state)}/poll`, { method: 'POST' }),
  cancelWorkbuddyLogin: (state) => request(`/api/oauth/workbuddy/login/${encodeURIComponent(state)}`, { method: 'DELETE' }),
  refreshWorkbuddyAccount: (providerId, keyId) => request(`/api/oauth/workbuddy/accounts/${providerId}/${keyId}/refresh`, { method: 'POST' }),
  getWorkbuddyCheckin: (providerId, keyId) => request(`/api/oauth/workbuddy/accounts/${providerId}/${keyId}/checkin`),
  workbuddyCheckin: (providerId, keyId) => request(`/api/oauth/workbuddy/accounts/${providerId}/${keyId}/checkin`, { method: 'POST' }),
  getWorkbuddyCredits: (providerId, keyId) => request(`/api/oauth/workbuddy/accounts/${providerId}/${keyId}/credits`),
  cancelCodexDevice: (sessionId) => request(`/api/oauth/codex/device/${sessionId}`, { method: 'DELETE' }),
  refreshCodexAccount: (providerId, keyId) => request(`/api/oauth/codex/accounts/${providerId}/${keyId}/refresh`, { method: 'POST' }),

  // 转换层账号池（chatgpt2api）。网关代理这一层，浏览器拿不到转换层 auth-key。
  // 加号走 OAuth PKCE：start 给链接，finish 用 callback 换 refresh_token。
  getChatgptAccounts: (providerId) =>
    request(`/api/chatgpt-accounts${providerId ? `?provider_id=${encodeURIComponent(providerId)}` : ''}`),
  importChatgptAccounts: (providerId, tokens) =>
    request('/api/chatgpt-accounts/import', { method: 'POST', body: JSON.stringify({ provider_id: providerId, tokens }) }),
  refreshChatgptAccounts: (providerId, tokens) =>
    request('/api/chatgpt-accounts/refresh', { method: 'POST', body: JSON.stringify({ provider_id: providerId, tokens }) }),
  // 删除生图账号：可按 tokens（全量）、targets=[{email?, token_tail?}]（精确，前端按钮走这条）
  // 或旧集合写法 emails / token_tails。服务端按标识反查完整 token 再删。
  deleteChatgptAccounts: (providerId, { tokens, emails, tokenTails, targets } = {}) =>
    request('/api/chatgpt-accounts', {
      method: 'DELETE',
      body: JSON.stringify({ provider_id: providerId, tokens, emails, token_tails: tokenTails, targets })
    }),
  startChatgptOauth: (providerId, emailHint) =>
    request('/api/chatgpt-accounts/oauth/start', { method: 'POST', body: JSON.stringify({ provider_id: providerId, email_hint: emailHint || '' }) }),
  finishChatgptOauth: (providerId, sessionId, callback) =>
    request('/api/chatgpt-accounts/oauth/finish', { method: 'POST', body: JSON.stringify({ provider_id: providerId, session_id: sessionId, callback }) }),

  // 系统更新（比对上游仓库并一键更新）
  checkUpdate: (force = false) => request(`/api/update/check${force ? '?force=1' : ''}`),
  // forceMode：soft / normal / hard（强制更新档位）。不传就是常规更新。
  applyUpdate: (forceMode = null) =>
    request('/api/update/apply', {
      method: 'POST',
      body: JSON.stringify(forceMode ? { force: forceMode } : {})
    })
}

export function notifyError(err, fallback = '操作失败') {
  ElMessage.error(err?.message || fallback)
}

export default api
