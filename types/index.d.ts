export type RecentFiles = string[]
export type SeenAt = Record<string, number>

declare module 'claude-code' {
  interface PluginState {
    'copy-path': {
      recentFiles: RecentFiles
      // 每個檔案最後一次被 Claude 產生或修改的時間（毫秒）
      seenAt: SeenAt
      query: string
      copiedPath: string | null
      // 這個對話的固定編號（第一則訊息的編號），找不到時是 null
      conversationKey: string | null
      // 這次執行是否已經從硬碟讀回筆記本
      isLoaded: boolean
      // 面板裡被收起來的檔案類型（例如 'code'），跨對話記住
      hiddenKinds: string[]
      // 面板一次畫出幾張卡片
      showCount: number
    }
  }
}
