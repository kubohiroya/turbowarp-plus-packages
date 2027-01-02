// SPDX-License-Identifier: MPL-2.0
import type {EditorCatalog} from './extension-catalog.ts';

// Order here is presentation order. Dependency domains and runtime order are independent.
export const groups = [
  {
    id: 'variables',
    title: 'Variables and functions',
    titleJa: '変数と関数',
    palette: true,
    extensions: ['kubohiroyanameddata', 'kubohiroyanamedvalues', 'kubohiroyanamedfunctions', 'kubohiroyaruntimeexpression', 'kubohiroyaevents']
  },
  {
    id: 'storage',
    title: 'Data and storage',
    titleJa: 'データと保存',
    palette: true,
    extensions: [
      'kubohiroyastructureddata',
      'kubohiroyatable',
      'kubohiroyaarrays',
      'kubohiroyacollections',
      'kubohiroyadataobserver',
      'kubohiroyayamljson',
      'kubohiroyakvs',
      'kubohiroyabrowserstorage',
      'kubohiroyabinarydata',
      'kubohiroyauuid'
    ]
  },
  {
    id: 'documents',
    title: 'Text and documents',
    titleJa: 'テキストと文書',
    palette: true,
    extensions: ['kubohiroyatextlines', 'kubohiroyamarkdown', 'kubohiroyahtml', 'kubohiroyadocumentdata']
  },
  {
    id: 'stage',
    title: 'Stage and presentation',
    titleJa: 'ステージと演出',
    palette: true,
    extensions: [
      'kubohiroyasvgtext',
      'kubohiroyabubble',
      'kubohiroyaactors',
      'kubohiroyachatui',
      'kubohiroyastructureddatavisualizer',
      'kubohiroyaassetcache',
      'kubohiroyaextendednotification',
      'kubohiroyaturbowarptitlemenu',
      'kubohiroyakamishibai4'
    ]
  },
  {
    id: 'devices',
    title: 'Input and devices',
    titleJa: '入力と機器',
    palette: true,
    extensions: ['kubohiroyaasyncinput', 'kubohiroyawebusbpasori', 'kubohiroyasesame']
  },
  {
    id: 'camera',
    title: 'Camera and QR codes',
    titleJa: 'カメラとQRコード',
    palette: true,
    extensions: ['kubohiroyacamerasource', 'kubohiroyacameracalibration', 'kubohiroyaqrdisplay', 'kubohiroyazxing']
  },
  {
    id: 'recognition',
    title: 'Recognition and voice AI',
    titleJa: '画像認識と音声AI',
    palette: true,
    extensions: ['kubohiroyatm', 'kubohiroyawebspeech', 'kubohiroyavoicechat', 'kubohiroyaopenairealtime']
  },
  {
    id: 'space',
    title: '3D and AR',
    titleJa: '3DとAR',
    palette: true,
    extensions: [
      'turbowarpaframe',
      'kubohiroya3dsceneruntime',
      'kubohiroyaar',
      'kubohiroyatimespacesync',
      'kubohiroyarealtimemotioncapture'
    ]
  },
  {
    id: 'web',
    title: 'Communication and web apps',
    titleJa: '通信とWebアプリ',
    palette: true,
    extensions: [
      'kubohiroyachat',
      'kubohiroyawebrtc',
      'kubohiroyawebrtcqrcodepairing',
      'kubohiroyaturbowarphttpserver',
      'kubohiroyacloudflareworker',
      'kubohiroyareactislands',
      'kubohiroyajotaiadapter'
    ]
  },
  {
    id: 'testing',
    title: 'Computation and testing',
    titleJa: '計算とテスト',
    palette: true,
    extensions: ['kubohiroyacompute', 'kubohiroyaparallel', 'kubohiroyadiagnosticoverlay', 'kubohiroyatest']
  },
  {
    id: 'upcoming',
    title: 'In development',
    titleJa: '開発中',
    palette: false,
    extensions: ['kubohiroyavisualtracking', 'kubohiroyaphotogrammetry']
  },
  {
    id: 'authoring',
    title: 'Extension development',
    titleJa: '拡張開発',
    palette: false,
    extensions: ['kubohiroyaexampleextension']
  },
  {
    id: 'legacy',
    title: 'Legacy compatibility',
    titleJa: '旧形式の互換対応',
    palette: false,
    extensions: ['kubohiroyakamishibaiauthoring4']
  },
  {
    id: 'local',
    title: 'Included with Plus Editor',
    titleJa: 'Plus Editor 同梱',
    palette: false,
    extensions: ['plusstage', 'twplusactorstate', 'kubohiroyaeditorguide']
  }
];

/**
 * Extensions the Plus host builds into its own runtime and publishes no code for. The standard TurboWarp Packager has
 * neither, so its HTML stops at "Unknown extension" for the whole project, however little of one is used. This is
 * apart from the display group: a host extension may be listed under an ordinary category.
 */
export const plusOnly = ['plusstage', 'twplusactorstate', 'kubohiroyaeditorguide'];

export interface MetaDefinition {
  id: string;
  category: string;
  name: string;
  nameJa: string;
  description: string;
  descriptionJa: string;
  version?: string;
  author?: string;
  icon?: string;
  runtime?: string;
  members: string[];
}
const sets: MetaDefinition[] = [
  {
    id: 'plusmetadataprocessing',
    category: 'storage',
    name: 'Plus Data processing',
    nameJa: 'Plus データ処理',
    description: 'Define and transform data with named functions.',
    descriptionJa: '名前付き関数でデータを定義、変換します。',
    members: [
      'kubohiroyanameddata',
      'kubohiroyanamedvalues',
      'kubohiroyanamedfunctions',
      'kubohiroyastructureddata',
      'kubohiroyayamljson'
    ]
  },
  {
    id: 'plusmetawriting',
    category: 'documents',
    name: 'Plus Writing',
    nameJa: 'Plus 文書作成',
    description: 'Compose documents from lines of text.',
    descriptionJa: '行単位のテキストから文書を作ります。',
    members: ['kubohiroyatextlines', 'kubohiroyamarkdown', 'kubohiroyahtml', 'kubohiroyadocumentdata']
  },
  {
    id: 'plusmetapresentation',
    category: 'stage',
    name: 'Plus Presentation',
    nameJa: 'Plus プレゼンテーション',
    description: 'Present text and assets with input cues.',
    descriptionJa: '文字や素材を表示し、入力に合わせて進めます。',
    members: ['kubohiroyasvgtext', 'kubohiroyabubble', 'kubohiroyaassetcache', 'kubohiroyaextendednotification']
  },
  {
    id: 'plusmetakamishibaicreation',
    category: 'stage',
    name: 'Plus Kamishibai creation',
    nameJa: 'Plus 紙芝居制作',
    description: 'Combine a story with extra stage effects.',
    descriptionJa: '紙芝居と演出用ブロックを組み合わせます。',
    members: [
      'kubohiroyakamishibai4',
      'kubohiroyabubble',
      'kubohiroyasvgtext',
      'kubohiroyaassetcache',
      'kubohiroyaasyncinput'
    ]
  },
  {
    id: 'plusmetaqrcodes',
    category: 'camera',
    name: 'Plus QR codes',
    nameJa: 'Plus QRコード',
    description: 'Show and scan QR codes.',
    descriptionJa: 'QRコードを表示してカメラで読み取ります。',
    members: ['kubohiroyacamerasource', 'kubohiroyaqrdisplay', 'kubohiroyazxing']
  },
  {
    id: 'plusmetaimagerecognition',
    category: 'recognition',
    name: 'Plus Image recognition',
    nameJa: 'Plus 映像認識',
    description: 'Calibrate the camera and recognize images.',
    descriptionJa: 'カメラを校正し、画像を認識します。',
    members: ['kubohiroyacamerasource', 'kubohiroyacameracalibration', 'kubohiroyatm']
  },
  {
    id: 'plusmetaaivoicechat',
    category: 'recognition',
    name: 'Plus AI voice chat',
    nameJa: 'Plus AI音声対話',
    description: 'Recognize speech and talk with AI.',
    descriptionJa: '音声認識と読み上げでAIと会話します。',
    members: ['kubohiroyawebspeech', 'kubohiroyavoicechat', 'kubohiroyaopenairealtime']
  },
  {
    id: 'plusmeta3dandar',
    category: 'space',
    name: 'Plus 3D and AR',
    nameJa: 'Plus 3D・AR',
    description: 'Use 3D scenes with a camera.',
    descriptionJa: 'カメラと3Dシーンを組み合わせます。',
    members: ['turbowarpaframe', 'kubohiroya3dsceneruntime', 'kubohiroyaar', 'kubohiroyacamerasource']
  },
  {
    id: 'plusmetarealtimecommunication',
    category: 'web',
    name: 'Plus Real-time communication',
    nameJa: 'Plus リアルタイム通信',
    description: 'Pair with a QR code and exchange messages.',
    descriptionJa: 'QRコードで接続し、端末間で通信します。',
    members: ['kubohiroyawebrtc', 'kubohiroyawebrtcqrcodepairing', 'kubohiroyacamerasource', 'kubohiroyazxing']
  },
  {
    id: 'plusmetawebapps',
    category: 'web',
    name: 'Plus Web apps',
    nameJa: 'Plus Webアプリ',
    description: 'Connect an HTTP server with a web interface.',
    descriptionJa: 'HTTPサーバーとWeb画面を組み合わせます。',
    members: [
      'kubohiroyaturbowarphttpserver',
      'kubohiroyahtml',
      'kubohiroyareactislands',
      'kubohiroyajotaiadapter',
      'kubohiroyastructureddata'
    ]
  }
];

export function withExtensionDisplay(catalog: EditorCatalog, definitions = sets) {
  const available = new Set(catalog.extensions.map((entry) => entry.id));
  for (const id of plusOnly) if (available.has(id)) throw new Error('Published extension declared as Plus only: ' + id);
  const assigned = new Set<string>();
  const categories = groups.map((group) => ({
    ...group,
    extensions: group.extensions.filter((id) => {
      if (assigned.has(id)) throw new Error('Duplicate display assignment: ' + id);
      if (group.id === 'local' && !plusOnly.includes(id)) throw new Error('Host extension without a packaging kind: ' + id);
      assigned.add(id);
      return group.id === 'local' || available.has(id);
    })
  }));
  const extra = [...available].filter((id) => !assigned.has(id));
  if (extra.length) categories.push({id: 'other', title: 'Other', titleJa: 'その他', palette: false, extensions: extra});
  // A withdrawn build must never turn a set into a partial installation.
  const index = new Map<string, MetaDefinition>();
  for (const set of definitions) {
    if (
      assigned.has(set.id) ||
      available.has(set.id) ||
      index.has(set.id) ||
      !set.members.length ||
      !categories.some((group) => group.id === set.category)
    )
      throw new Error('Invalid meta extension: ' + set.id);
    index.set(set.id, set);
  }
  const visiting = new Set<string>();
  const resolved = new Map<string, boolean>();
  const ready = (id: string): boolean => {
    if (visiting.has(id)) throw new Error('Cyclic meta extension: ' + id);
    const set = index.get(id);
    if (!set) {
      if (!available.has(id) && !assigned.has(id)) throw new Error('Unknown member: ' + id);
      return available.has(id);
    }
    if (resolved.has(id)) return resolved.get(id)!;
    visiting.add(id);
    const enabled = set.members.map(ready).every(Boolean) && (!set.runtime || available.has(set.runtime));
    visiting.delete(id);
    resolved.set(id, enabled);
    return enabled;
  };
  const meta = definitions
    .filter((set) => ready(set.id))
    .map((set) => ({
      version: '1.0.0',
      author: 'TurboWarp Plus',
      icon: 'layers',
      ...set
    }));
  // Which HTML exporter runs a project, known from the kind of its extensions before anything is exported.
  const packaging = {standard: [...available], plusOnly: [...plusOnly]};
  return {...catalog, display: {categories, meta, packaging}};
}

export type DisplayCatalog = ReturnType<typeof withExtensionDisplay>;
