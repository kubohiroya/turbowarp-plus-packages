// #455. A fruit shop whose functions keep variables of `scope` blocks, built with real VM blocks.
const NV = 'kubohiroyanamedvalues_', NF = 'kubohiroyanamedfunctions_', TABLE = 'kubohiroyatable_', EVENTS = 'kubohiroyaevents_';
export const ids = {nv: 'kubohiroyanamedvalues', nf: 'kubohiroyanamedfunctions', table: 'kubohiroyatable', events: 'kubohiroyaevents'};
export const functionId = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const fruits = [{name: 'apple', price: 150}, {name: 'plum', price: 80}, {name: 'pear', price: 100}];

/** What the lists hold after the green flag when everything works. */
export const expected = {
  // Made with 100; then the variable became 200 and the scope ended.
  minimum: ['200', '[{"name":"apple","price":150}]', 'true', 'false', 'false'],
  // The function stops at the block that sets what it captured, and the variable outside keeps its value.
  readOnly: ['', '100', '100'],
  shared: ['[1,{"deep":"old"}]', '{"list":[1,2],"deep":{"a":1}}'],
  recursion: ['120', '1', '2', '3'],
  concurrent: ['[1,2,3]'],
  clones: ['1:1', '2:2', '3:3'],
  constants: ['true', 'true', 'true', 'true'],
  deleted: ['', 'NOT_FOUND'],
  events: ['own 100 pear', 'other 100 pear'],
  state: ['true'],
  // Restoring puts the text of the handle back, but not the subscription that was ended.
  subscriptions: ['heard', 'true'],
  // These two also run without the other extension. Without Named Functions the last one is UNAVAILABLE.
  functionsOnly: ['[{"name":"apple","price":150}]'],
  valuesOnly: ['200', '', 'NOT_FOUND']
};

/** The extensions whose blocks a part has. */
const both = ['nv', 'nf'];
export const partNeeds = {
  minimum: [...both, 'table'], readOnly: both, shared: both, recursion: both, concurrent: both, clones: both, constants: both,
  deleted: ['nf'], events: [...both, 'events'], state: both, subscriptions: [...both, 'events'], functionsOnly: ['nf', 'table'], valuesOnly: ['nv', 'table']
};

/** A small tree becomes blocks: {op, in, fields, body, mutation}. Strings are typed in. */
const b = (op, inputs = {}, fields = {}, more = {}) => ({op, inputs, fields, ...more});
const get = name => ({variable: name});
const scopeVar = name => b(NV + 'scopeVariable', {}, {NAME: name});
const setScope = (name, VALUE) => b(NV + 'setScopeVariable', {VALUE}, {NAME: name});
const scope = (variables, body) => {
  const names = Object.keys(variables), keys = names.map((_, i) => 'v' + (i + 1));
  return b(NV + 'scope', Object.fromEntries(keys.map((key, i) => [key, variables[names[i]]])), {},
    {body, mutation: {tagName: 'mutation', children: [], ids: JSON.stringify(keys), names: JSON.stringify(names)}});
};
const anonymous = (PARAMETERS, body) => b(NF + 'anonymousFunction', {PARAMETERS}, {}, {body});
const argument = PATH => b(NF + 'functionArgument', {PATH});
const giveBack = VALUE => b(NF + 'returnValue', {VALUE});
const call = (NAME, ARGS) => b(NF + 'callFunction', {NAME, ARGS});
const set = (name, VALUE) => b('data_setvariableto', {VALUE}, {VARIABLE: [name, 'v-' + name]});
const log = (name, ITEM) => b('data_addtolist', {ITEM}, {LIST: [name, 'l-' + name]});
const gt = (OPERAND1, OPERAND2) => b('operator_gt', {OPERAND1, OPERAND2});
const join = (STRING1, STRING2) => b('operator_join', {STRING1, STRING2});
const define = (NAME, parameters, body, {run = 'instant'} = {}) => b(NF + 'defineFunction',
  {NAME, DESCRIPTION: '', SCHEMA: JSON.stringify({type: 'object', properties: parameters}), RETURNS: ''},
  {EXPORT: 'none', RUN: run, SCOPE: 'sprite'}, {next: body});
/** As the dialog of the editor makes it. Whatever calls it finds it by its id. */
const defineWithId = (id, name, body) => b(NF + 'defineFunctionWithArguments', {}, {}, {next: body, mutation: {tagName: 'mutation', children: [], blockInfo: {
  opcode: 'defineFunctionWithArguments', blockType: 'hat', isDynamic: true, isEdgeActivated: false, text: 'define ' + name, arguments: {},
  namedDefinition: {id, name, scope: 'sprite', description: '', schema: '{"type":"object","properties":{"price":{"type":"number"}}}', returns: '', exportAs: 'none', runMode: 'instant'}}}});
const event = (extension, name = 'sold') => ({menu: [extension + 'menu_events', 'events', `${name}:${name}`]});
const reference = name => b(NF + 'functionReference', {}, {FUNCTION: name});
const above = limit => anonymous('row', [giveBack(gt(argument('row.price'), limit))]);

const parts = {
  minimum: [
    scope({min: '100'}, [set('expensive', above(scopeVar('min'))), setScope('min', '200'), log('minimum', scopeVar('min'))]),
    log('minimum', b(TABLE + 'filterRows', {FN: get('expensive')}, {}, {list: 'fruits'})),
    ...[150, 100, 80].map(price => log('minimum', call(get('expensive'), `{"row":{"price":${price}}}`)))
  ],
  readOnly: [
    scope({min: '100'}, [
      set('work', anonymous('', [setScope('min', '999'), giveBack('went on')])), log('readOnly', call(get('work'), '{}')),
      set('work', anonymous('', [giveBack(scopeVar('min'))])), log('readOnly', call(get('work'), '{}')), log('readOnly', scopeVar('min'))
    ])
  ],
  shared: [
    scope({list: '[1,{"deep":"old"}]'}, [set('work', anonymous('', [giveBack(scopeVar('list'))])), setScope('list', '[]')]),
    log('shared', call(get('work'), '{}')),
    // `value of JSON` gives an array or object itself, not its text.
    scope({object: b(NV + 'jsonValue', {TEXT: '{"list":[1,2],"deep":{"a":1}}'})}, [
      set('work', anonymous('', [giveBack(scopeVar('object'))])), setScope('object', b(NV + 'jsonValue', {TEXT: '{"list":[]}'}))]),
    log('shared', call(get('work'), '{}'))
  ],
  recursion: [
    log('recursion', call('factorial', '{"n":5}')),
    ...[1, 2, 3].map(n => b('data_addtolist', {ITEM: call('keeper', `{"n":${n}}`)}, {LIST: ['kept', 'l-kept']})),
    ...[1, 2, 3].map(n => log('recursion', call(b('data_itemoflist', {INDEX: String(n)}, {LIST: ['kept', 'l-kept']}), '{}')))
  ],
  concurrent: [
    ...[1, 2, 3].map(n => set('p' + n, b(NF + 'startFunction', {NAME: 'slow', ARGS: `{"n":${n}}`}))),
    log('concurrent', b(NF + 'awaitAll', {PROMISES: join(join(join('[', get('p1')), join(',', get('p2'))), join(join(',', get('p3')), ']'))}))
  ],
  clones: [
    ...[1, 2, 3].flatMap(n => [b('data_setvariableto', {VALUE: String(n)}, {VARIABLE: ['mine', 'v-mine']}), b('control_create_clone_of', {CLONE_OPTION: {menu: ['control_create_clone_of_menu', 'CLONE_OPTION', '_myself_']}})]),
    b('control_wait_until', {CONDITION: b('operator_equals', {OPERAND1: b('data_lengthoflist', {}, {LIST: ['clones', 'l-clones']}), OPERAND2: '3'})})
  ],
  constants: [
    log('constants', call(b(NV + 'constant', {}, {NAME: 'by name'}), '{"price":150}')),
    log('constants', call(b(NV + 'constant', {}, {NAME: 'by id'}), '{"price":150}')),
    // Plain names and references without an id, as older projects have them.
    log('constants', call('big', '{"price":150}')), log('constants', call('{"$function":"big","sprite":"Shop"}', '{"price":150}'))
  ],
  deleted: [log('deleted', call('{"$function":"#no-such-block","sprite":"Shop"}', '{}'))],
  events: [
    scope({min: '100'}, [
      b(NV + 'addEventHandler', {EVENT: event(NV), NAME: 'h', FUNCTION: anonymous('event', [log('events', join('own ', join(scopeVar('min'), ' pear')))]), LIMIT: '1'},
        {TIMES: 'always'}),
      set('handle', b(EVENTS + 'subscribe', {EVENT: event(EVENTS), FUNCTION: anonymous('event', [log('events', join('other ', join(scopeVar('min'), ' pear')))])})),
      setScope('min', '200')
    ]),
    b(NV + 'sendEventAndWait', {EVENT: event(NV), DATA: ''}),
    b(EVENTS + 'sendAndWait', {EVENT: event(EVENTS), DATA: 'pear'})
  ],
  state: [
    scope({min: '100'}, [set('expensive', above(scopeVar('min')))]),
    set('saved', b(NV + 'captureState', {}, {WHO: '_stage_'})), set('expensive', ''),
    b(NV + 'restoreState', {TEXT: get('saved')}),
    // The lists are put back too, which are as they were.
    log('state', call(get('expensive'), '{"row":{"price":150}}'))
  ],
  subscriptions: [
    set('handle', b(EVENTS + 'subscribe', {EVENT: event(EVENTS, 'seen'), FUNCTION: anonymous('event', [log('subscriptions', 'heard')])})),
    b(EVENTS + 'sendAndWait', {EVENT: event(EVENTS, 'seen'), DATA: ''}),
    set('saved', b(NV + 'captureState', {}, {WHO: '_stage_'})), b(EVENTS + 'unsubscribe', {HANDLE: get('handle')}), set('handle', ''),
    b(NV + 'restoreState', {TEXT: get('saved')}),
    b(EVENTS + 'sendAndWait', {EVENT: event(EVENTS, 'seen'), DATA: ''}),
    log('subscriptions', gt(b('operator_length', {STRING: get('handle')}), '0'))
  ],
  functionsOnly: [log('functionsOnly', b(TABLE + 'filterRows', {FN: above('100')}, {}, {list: 'fruits'}))],
  valuesOnly: [
    scope({min: '100'}, [setScope('min', '200'), log('valuesOnly', scopeVar('min'))]),
    log('valuesOnly', b(TABLE + 'filterRows', {FN: 'nothing'}, {}, {list: 'fruits'})), log('valuesOnly', b(TABLE + 'lastError'))
  ]
};
const hats = [
  define('factorial', {n: {type: 'number'}}, [scope({mine: argument('n')}, [
    b('control_if', {CONDITION: gt('2', argument('n'))}, {}, {body: [giveBack('1')]}),
    // The inner call comes first, so its variable must not hide this one.
    giveBack(b('operator_multiply', {NUM1: call('factorial', join('{"n":', join(b('operator_subtract', {NUM1: argument('n'), NUM2: '1'}), '}'))), NUM2: scopeVar('mine')}))
  ])]),
  define('keeper', {n: {}}, [scope({mine: argument('n')}, [giveBack(anonymous('', [giveBack(scopeVar('mine'))]))])]),
  define('slow', {n: {}}, [scope({mine: argument('n')}, [b('control_wait', {DURATION: '0.05'}), giveBack(scopeVar('mine'))])], {run: 'frames'}),
  define('big', {price: {type: 'number'}}, [giveBack(gt(argument('price'), '100'))]),
  defineWithId(functionId, 'renamed since', [giveBack(gt(argument('price'), '100'))]),
  b(NV + 'defineConstant', {NAME: 'by name', VALUE: reference('big')}, {}),
  b(NV + 'defineConstant', {NAME: 'by id', VALUE: reference(functionId + ':its first name')}, {}, {}),
  b('control_start_as_clone', {}, {}, {next: [
    scope({own: {variable: 'mine'}}, [b('data_setvariableto', {VALUE: anonymous('', [giveBack(scopeVar('own'))])}, {VARIABLE: ['function', 'v-function']}), setScope('own', 'changed')]),
    // All are there before the first one calls.
    b('control_wait', {DURATION: '0.1'}),
    b('control_wait_until', {CONDITION: b('operator_equals', {OPERAND1: b('data_lengthoflist', {}, {LIST: ['clones', 'l-clones']}), OPERAND2: b('operator_subtract', {NUM1: {variable: 'mine'}, NUM2: '1'})})}),
    log('clones', join(join({variable: 'mine'}, ':'), call({variable: 'function'}, '{}'))), b('control_delete_this_clone')
  ]})
];

/** `names` are the parts to put into the script of the green flag, and `loaded` the extensions that the project uses. */
export function shop(asset, {names = Object.keys(parts), loaded = Object.keys(ids)} = {}) {
  const blocks = {};
  let made = 0;
  const own = new Set(['mine', 'function']);
  const variableOf = name => [12, name, 'v-' + name];
  function place(node, parent, id = 'b' + made++) {
    const block = blocks[id] = {opcode: node.op, next: null, parent, inputs: {}, shadow: false, topLevel: parent === null,
      fields: Object.fromEntries(Object.entries(node.fields).map(([key, value]) => [key, Array.isArray(value) ? value : [value, null]])),
      ...(parent === null ? {x: 40, y: 200 * made} : {}), ...(node.mutation ? {mutation: node.mutation} : {})};
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value === 'string') block.inputs[key] = [1, [10, value]];
      else if (value.variable) block.inputs[key] = [3, variableOf(value.variable), [10, '']];
      else if (value.menu) {
        const [op, field, choice] = value.menu, menu = 'b' + made++;
        blocks[menu] = {opcode: op, next: null, parent: id, inputs: {}, fields: {[field]: [choice, null]}, shadow: true, topLevel: false};
        block.inputs[key] = [1, menu];
      } else block.inputs[key] = key === 'CONDITION' ? [2, place(value, id)] : [3, place(value, id), [10, '']];
    }
    if (node.list) {
      const menu = 'b' + made++;
      blocks[menu] = {opcode: TABLE + 'menu_lists', next: null, parent: id, inputs: {}, shadow: true, topLevel: false,
        fields: {lists: [JSON.stringify({listId: 'l-' + node.list, scope: 'stage'}), null]}};
      block.inputs.LIST = [1, menu];
    }
    if (node.body?.length) block.inputs.SUBSTACK = [2, chain(node.body, id)];
    if (node.next) block.next = chain(node.next, id);
    return id;
  }
  function chain(nodes, parent) {
    let first;
    for (const node of nodes) {
      const id = place(node, parent);
      if (first === undefined) first = id;
      else blocks[parent].next = id;
      parent = id;
    }
    return first;
  }
  place(b('event_whenflagclicked', {}, {}, {next: [...['kept', ...names].map(name => b('data_deletealloflist', {}, {LIST: [name, 'l-' + name]})), ...names.flatMap(name => parts[name])]}), null, 'flag');
  const missing = Object.entries(ids).filter(([key]) => !loaded.includes(key)).map(([, id]) => id + '_');
  const has = node => !missing.some(prefix => JSON.stringify(node).includes(prefix));
  for (const hat of hats.filter(has)) place(hat, null);
  const costume = {name: 'blank', dataFormat: 'svg', assetId: asset, md5ext: asset + '.svg', rotationCenterX: 1, rotationCenterY: 1};
  const common = {costumes: [costume], currentCostume: 0, sounds: [], volume: 100, broadcasts: {}, comments: {}};
  const variables = ['expensive', 'work', 'handle', 'saved', 'p1', 'p2', 'p3'];
  const definitions = ['sold', 'seen'].map(name => ({id: name, kind: 'symbol', name, scope: 'global', use: 'event'}));
  return {
    targets: [
      {...common, isStage: true, name: 'Stage', blocks: {}, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null,
        variables: Object.fromEntries(variables.map(name => ['v-' + name, [name, '']])),
        lists: {'l-fruits': ['fruits', fruits.map(row => JSON.stringify(row))], 'l-kept': ['kept', []],
          ...Object.fromEntries(Object.keys(expected).map(name => ['l-' + name, [name, []]]))},
        ...(loaded.includes('nv') ? {extensionStorage: {[ids.nv]: {version: 1, definitions}}} : {})},
      {...common, isStage: false, name: 'Shop', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around',
        variables: Object.fromEntries([...own].map(name => ['v-' + name, [name, '']])), lists: {}}
    ],
    monitors: [], extensions: loaded.map(key => ids[key]), meta: {semver: '3.0.0', vm: '0.2.0', agent: 'closures compat'}
  };
}
