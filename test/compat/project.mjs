// #447. Generate a small project with real VM blocks, including menus that have to survive target ID changes.
export const variable = JSON.stringify({variableId: 'hp'});
export const list = JSON.stringify({listId: 'prices', scope: 'sprite'});
export const expected = {life: 23, hasHP: true, names: '["HP"]', sum: 30, observed: 1, messages: 1, phase: 'out', received: 'jump', deliveries: 1};

export const roles = ['亀', '浦島太郎', '乙姫'];
export const keyed = {...expected, names: '["HP","actorName"]', recipient: roles[1], directData: '指定席',
  directCount: 1, stillRegistered: false, targetMatch: true, legacyMatch: true};

export function results(keys, mode = 'host') {
  const result = keys ? keyed : expected;
  if (mode === 'catalog') return {...result, writes: 1};
  if (mode !== 'delivery') return result;
  const {sum, observed, messages, phase, ...delivery} = result;
  return delivery;
}

export function project(asset, keys = false, mode = 'host') {
  const deliveryOnly = mode === 'delivery';
  const afterMake = deliveryOnly ? 'send' : 'sum';
  const costume = {name: 'blank', dataFormat: 'svg', assetId: asset, md5ext: asset + '.svg',
    rotationCenterX: 1, rotationCenterY: 1};
  const common = {costumes: [costume], currentCostume: 0, sounds: [], volume: 100, broadcasts: {}, comments: {}};
  const blocks = {};
  function block(id, opcode, parent, next, inputs = {}, fields = {}) {
    blocks[id] = {opcode, parent, next, inputs, fields, shadow: false, topLevel: parent === null,
      ...(parent === null ? {x: 40, y: 30 + 150 * Object.keys(blocks).length} : {})};
  }
  const literal = value => [1, [10, value]];
  const reporter = id => [3, id, [10, '']];
  function record(id, parent, next, opcode, inputs) {
    block(id, 'data_setvariableto', parent, next, {VALUE: reporter(id + 'Value')}, {VARIABLE: [id, id]});
    block(id + 'Value', opcode, id, null, inputs);
  }
  const view = {VIEW: literal('class')};
  const speaker = {...view, SPEAKER: literal('teacher')};
  const create = {CLONE_OPTION: literal('_myself_')};
  if (keys) {
    // Each clone inherits its own role. Only the new fixture has the legacy name variable.
    block('flag', 'event_whenflagclicked', null, 'role0');
    roles.forEach((role, i) => {
      block('role' + i, 'data_setvariableto', i ? 'make' + (i - 1) : 'flag', 'make' + i,
        {VALUE: literal(role)}, {VARIABLE: ['actorName', 'role']});
      block('make' + i, 'control_create_clone_of', 'role' + i, i + 1 < roles.length ? 'role' + (i + 1) : 'restore', create);
    });
    block('restore', 'data_setvariableto', 'make2', 'waitForKey', {VALUE: literal('')}, {VARIABLE: ['actorName', 'role']});
    const address = {SPRITE: literal('Villager'), KEY: literal(roles[1])};
    block('waitForKey', 'control_wait_until', 'restore', 'make', {CONDITION: [2, 'registered']});
    block('registered', 'kubohiroyaactors_hasKey', 'waitForKey', null, address);
    block('make', 'kubohiroyaactors_sendToKey', 'waitForKey', afterMake,
      {...address, EVENT: literal('go:Jump'), DATA: literal('指定席')});

    // Renaming the recipient must not change its key. The old lookup must use the new name.
    block('direct', 'kubohiroyaactors_whenAddressed', null, 'recipient', {}, {EVENT: ['go:Jump', null]});
    record('recipient', 'direct', 'rename', 'kubohiroyaactors_myName');
    block('rename', 'kubohiroyaactors_nameSelf', 'recipient', 'targetMatch', {NAME: literal('太郎')});
    record('targetMatch', 'rename', 'legacyMatch', 'operator_equals',
      {OPERAND1: reporter('me'), OPERAND2: reporter('byKey')});
    block('me', 'kubohiroyaactors_self', 'targetMatchValue', null);
    block('byKey', 'kubohiroyaactors_getByKey', 'targetMatchValue', null, address);
    record('legacyMatch', 'targetMatch', 'directData', 'operator_equals',
      {OPERAND1: reporter('legacyMe'), OPERAND2: reporter('byName')});
    block('legacyMe', 'kubohiroyaactors_self', 'legacyMatchValue', null);
    block('byName', 'kubohiroyaactors_find', 'legacyMatchValue', null, {SPRITE: literal('Villager'), NAME: literal('太郎')});
    record('directData', 'legacyMatch', 'release', 'kubohiroyaactors_eventData');
    block('release', 'kubohiroyaactors_unregisterKey', 'directData', 'stillRegistered');
    record('stillRegistered', 'release', 'incrementDirect', 'kubohiroyaactors_hasKey', address);
    block('incrementDirect', 'data_changevariableby', 'stillRegistered', null, {VALUE: [1, [4, '1']]},
      {VARIABLE: ['directCount', 'directCount']});
  } else {
    block('flag', 'event_whenflagclicked', null, 'make');
    block('make', 'control_create_clone_of', 'flag', afterMake, create);
  }
  if (!deliveryOnly) {
    record('sum', 'make', 'start', 'kubohiroyatable_sum', {LIST: literal(list), COLUMN: literal('price')});
    const write = mode === 'catalog';
    block('start', 'kubohiroyadataobserver_start', 'sum', write ? 'parse' : 'compare', {NAME: literal('A'), MODE: literal('counts')});
    if (write) {
      // Count an operation on the registered Structured Data instance.
      block('parse', 'kubohiroyastructureddata_parseJson', 'start', 'writes', {NAME: literal('A'), TEXT: literal('[1]')});
      record('writes', 'parse', 'compare', 'kubohiroyadataobserver_count', {NAME: literal('A'), OP: literal('write')});
    }
    block('compare', 'kubohiroyadataobserver_compare', write ? 'writes' : 'start', 'observed', {NAME: literal('A')});
    record('observed', 'compare', 'view', 'kubohiroyadataobserver_count', {NAME: literal('A'), OP: literal('compare')});
    block('view', 'kubohiroyachatui_createView', 'observed', 'speaker', view);
    block('speaker', 'kubohiroyachatui_setSpeaker', 'view', 'say', {...speaker, NAME: literal('先生'), SIDE: literal('left')});
    block('say', 'kubohiroyachatui_say', 'speaker', 'messages', {...speaker, TEXT: literal('Hello')});
    record('messages', 'say', 'phase', 'kubohiroyachatui_count', view);
    record('phase', 'messages', 'send', 'kubohiroyachat_phase');
  }
  block('send', 'kubohiroyaevents_send', deliveryOnly ? 'make' : 'phase', null, {EVENT: literal('go:Jump'), DATA: literal('jump')});
  block('receive', 'kubohiroyaevents_whenReceived', null, 'received', {}, {EVENT: ['go:Jump', null], N: ['1', null]});
  record('received', 'receive', 'inc', 'kubohiroyaevents_eventData');
  block('inc', 'data_changevariableby', 'received', null, {VALUE: [1, [4, '1']]}, {VARIABLE: ['deliveries', 'deliveries']});
  const stageBlocks = {};
  for (const id of ['receive', 'received', 'receivedValue', 'inc']) {
    stageBlocks[id] = blocks[id];
    delete blocks[id];
  }
  block('clone', 'control_start_as_clone', null, keys ? 'register' : 'change');
  if (keys) block('register', 'kubohiroyaactors_registerKey', 'clone', 'change',
    {KEY: [3, [12, 'actorName', 'role'], [10, '']]});
  block('change', 'data_setvariableto', keys ? 'register' : 'clone', 'life', {VALUE: reporter('number')}, {VARIABLE: ['HP', 'hp']});
  block('number', 'operator_add', 'change', null, {NUM1: [1, [4, '20']], NUM2: [1, [4, '3']]});
  record('life', 'change', 'hasHP', 'kubohiroyaactors_readVariable', {VARIABLE: literal(variable), REF: reporter('ref')});
  block('ref', 'kubohiroyaactors_self', 'lifeValue', null);
  record('hasHP', 'life', 'names', 'kubohiroyaactors_hasVariable', {VARIABLE: [1, 'hpMenu'], REF: reporter('hasRef')});
  block('hpMenu', 'kubohiroyaactors_menu_variables', 'hasHPValue', null, {}, {variables: [variable]});
  blocks.hpMenu.shadow = true;
  block('hasRef', 'kubohiroyaactors_self', 'hasHPValue', null);
  record('names', 'hasHP', null, 'kubohiroyaactors_listVariables', {REF: reporter('listRef')});
  block('listRef', 'kubohiroyaactors_self', 'namesValue', null);

  return {monitors: [], meta: {semver: '3.0.0'}, extensions: [], targets: [
    {...common, name: 'Stage', isStage: true, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off',
      variables: Object.fromEntries(Object.keys(results(keys, mode)).map(key =>
        [key, [key, ['deliveries', 'directCount'].includes(key) ? 0 : 'pending']])), lists: {}, blocks: stageBlocks,
      extensionStorage: {kubohiroyanamedvalues: {version: 1, definitions: [
        {kind: 'symbol', name: 'Jump', id: 'go', scope: 'global', use: 'event'}
      ]}}},
    {...common, name: 'Villager', isStage: false, layerOrder: 1, visible: true, x: 0, y: 0, size: 100,
      direction: 90, draggable: false, rotationStyle: 'all around', variables: {hp: ['HP', 100], ...(keys ? {role: ['actorName', '']} : {})},
      lists: {prices: ['prices', ['{"price":10}', '{"price":20}']]}, blocks}
  ]};
}
