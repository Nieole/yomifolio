/**
 * 本文件是还没改用 fetch 的调用处共用的 axios 实例（apiClient）与 axios 错误守卫。
 * 新写的请求直接用 fetch，配合 ./http 的小工具函数；getApiErrorMessage 在那里定义，这里转出，
 * 两种调用处的失败因此按同一套规则取文案。
 */

import axios from 'axios'
import { attachAuth } from '../utils/apiAuth'
import { REQUEST_TIMEOUT_MS } from './http'

export { getApiErrorMessage } from './http'

// apiClient 是全站统一的 axios 实例。不设 baseURL：沿用调用方现有的 /api/... 绝对路径，行为与
// 直接使用全局 axios 完全一致，仅把横切逻辑收拢到此实例上。withCredentials 携带会话 Cookie。
// REQUEST_TIMEOUT_MS 给所有请求兜底。没有超时的话，后端 handler 一旦阻塞（大库 FTS 重建、
// 卡住的外部元数据源、网络存储不可达），请求就永久挂起，UI 停在 loading 且无任何反馈。
// 30s 远高于正常接口耗时；确实耗时长的端点（触发扫描、批量操作）在调用处单独放宽。
export const apiClient = axios.create({ withCredentials: true, timeout: REQUEST_TIMEOUT_MS })

// apiClient 是独立实例，不会继承全局 axios 的拦截器，因此需在此单独挂载会话鉴权拦截器
// （携带 Cookie + 为改写类方法附加 X-CSRF-Token）。
apiClient.interceptors.request.use(attachAuth)

// 从 client 统一再导出 axios 的静态类型守卫，供各处判断错误/取消，避免消费方直接 import axios
// （可用 ESLint no-restricted-imports 收口，只允许 client.ts / apiAuth.ts 直接依赖 axios）。
export const isAxiosError = axios.isAxiosError
export const isCancel = axios.isCancel
