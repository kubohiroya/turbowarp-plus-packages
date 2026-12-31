// #447. Generate a small project with real VM blocks, including menus that have to survive target ID changes.
export const variable = JSON.stringify({variableId: 'hp'});
export const list = JSON.stringify({listId: 'prices', scope: 'sprite'});
export const expected = {life: 23, hasHP: true, names: '["HP"]', sum: 30, observed: 1, messages: 1, phase: 'out', received: 'jump', deliveries: 1};

export function project(asset) {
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
  block('flag', 'event_whenflagclicked', null, 'make');
  block('make', 'control_create_clone_of', 'flag', 'sum', {CLONE_OPTION: literal('_myself_')});
  record('sum', 'make', 'start', 'kubohiroyatable_sum', {LIST: literal(list), COLUMN: literal('price')});
  block('start', 'kubohiroyadataobserver_start', 'sum', 'compare', {NAME: literal('A'), MODE: literal('counts')});
  block('compare', 'kubohiroyadataobserver_compare', 'start', 'observed', {NAME: literal('A')});
  record('observed', 'compare', 'view', 'kubohiroyadataobserver_count', {NAME: literal('A'), OP: literal('compare')});
  block('view', 'kubohiroyachatui_createView', 'observed', 'speaker', view);
  block('speaker', 'kubohiroyachatui_setSpeaker', 'view', 'say', {...speaker, NAME: literal('先生'), SIDE: literal('left')});
  block('say', 'kubohiroyachatui_say', 'speaker', 'messages', {...speaker, TEXT: literal('Hello')});
  record('messages', 'say', 'phase', 'kubohiroyachatui_count', view);
  record('phase', 'messages', 'send', 'kubohiroyachat_phase');
  block('send', 'kubohiroyaevents_send', 'phase', null, {EVENT: literal('go:Jump'), DATA: literal('jump')});
  block('receive', 'kubohiroyaevents_whenReceived', null, 'received', {}, {EVENT: ['go:Jump', null], N: ['1', null]});
  record('received', 'receive', 'inc', 'kubohiroyaevents_eventData');
  block('inc', 'data_changevariableby', 'received', null, {VALUE: [1, [4, '1']]}, {VARIABLE: ['deliveries', 'deliveries']});
  const stageBlocks = {};
  for (const id of ['receive', 'received', 'receivedValue', 'inc']) {
    stageBlocks[id] = blocks[id];
    delete blocks[id];
  }
  block('clone', 'control_start_as_clone', null, 'change');
  block('change', 'data_setvariableto', 'clone', 'life', {VALUE: reporter('number')}, {VARIABLE: ['HP', 'hp']});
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
      variables: Object.fromEntries(Object.keys(expected).map(key => [key, [key, key === 'deliveries' ? 0 : 'pending']])), lists: {}, blocks: stageBlocks,
      extensionStorage: {kubohiroyanamedvalues: {version: 1, definitions: [
        {kind: 'symbol', name: 'Jump', id: 'go', scope: 'global', use: 'event'}
      ]}}},
    {...common, name: 'Villager', isStage: false, layerOrder: 1, visible: true, x: 0, y: 0, size: 100,
      direction: 90, draggable: false, rotationStyle: 'all around', variables: {hp: ['HP', 100]},
      lists: {prices: ['prices', ['{"price":10}', '{"price":20}']]}, blocks}
  ]};
}
