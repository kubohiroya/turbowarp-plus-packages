import {parseArgs} from 'node:util';
import {errorMessage} from './lib/errors.ts';
import {pinKamishibai} from './lib/pin-kamishibai.ts';

const help = `npm run pin:kamishibai -- <作品または講座のrepo名> --repos-dir <親dir> --version <4.0.x> [--apply]
公開済みの版と SB3 の SHA-256 を確認します。既定は対象と変更予定ファイルの表示のみ。
--apply で指定した1作品のローカルの版固定のみ更新します。再生成・公開は行いません。`;
try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {
    'repos-dir': {type: 'string'}, version: {type: 'string'}, apply: {type: 'boolean'}, help: {type: 'boolean'},
  }});
  if (values.help) console.log(help);
  else {
    if (positionals.length !== 1 || !values['repos-dir'] || !values.version) throw new Error(help);
    const result = await pinKamishibai(values['repos-dir'], positionals[0], values.version, values.apply);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(errorMessage(error));
  process.exitCode = 1;
}
