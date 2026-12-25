/** 公開するデモのサイトか。印は、デモのビルド（vite.demo.config.ts）が index.html に付ける */
export const isDemo = () => 'demo' in document.documentElement.dataset
