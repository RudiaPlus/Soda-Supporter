import manifest from '../../package.json' with { type: 'json' }

/** 動いているソーダのバージョン。package.json の1か所だけに書く */
export const SODA_VERSION: string = manifest.version
