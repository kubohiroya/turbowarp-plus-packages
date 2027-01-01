// #447. The projects of cross.mjs, built with real VM blocks. Each script starts with a message and logs its results.
import {b, builder} from './blocks.mjs';

export const ids = {nv: 'kubohiroyanamedvalues', nf: 'kubohiroyanamedfunctions', sd: 'kubohiroyastructureddata', table: 'kubohiroyatable',
  observer: 'kubohiroyadataobserver', events: 'kubohiroyaevents', clones: 'kubohiroyaactors'};
const op = (key, name, inputs, fields, more) => b(ids[key] + '_' + name, inputs, fields, more);
const log = ITEM => b('data_addtolist', {ITEM}, {LIST: ['log', 'l-log']});
const set = (name, VALUE) => b('data_setvariableto', {VALUE}, {VARIABLE: [name, 'v-' + name]});
const on = (name, ...next) => b('event_whenbroadcastreceived', {}, {BROADCAST_OPTION: [name, 'm-' + name]}, {next});
const anonymous = (PARAMETERS, body) => op('nf', 'anonymousFunction', {PARAMETERS}, {}, {body});
const argument = PATH => op('nf', 'functionArgument', {PATH});
const sold = 'sold:sold';
const untilOpen = b('control_wait_until', {CONDITION: b('operator_equals', {OPERAND1: {variable: 'open'}, OPERAND2: '1'})});

function project(asset, scripts, {own = {}, loaded}) {
  const {blocks, place} = builder();
  for (const script of scripts) place(script, null);
  const costume = {name: 'blank', dataFormat: 'svg', assetId: asset, md5ext: asset + '.svg', rotationCenterX: 1, rotationCenterY: 1};
  const common = {costumes: [costume], currentCostume: 0, sounds: [], volume: 100, comments: {}};
  const messages = scripts.flatMap(({fields}) => fields.BROADCAST_OPTION ? [fields.BROADCAST_OPTION] : []);
  const definitions = [{id: 'sold', kind: 'symbol', name: 'sold', scope: 'global', use: 'event'},
    {id: 'kept', kind: 'state', name: 'kept', scope: 'global', use: '_record_'}];
  return {
    targets: [
      {...common, isStage: true, name: 'Stage', blocks: {}, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off', textToSpeechLanguage: null,
        broadcasts: Object.fromEntries(messages.map(([name, id]) => [id, name])),
        variables: Object.fromEntries(['open', 'handle', 'saved'].map(name => ['v-' + name, [name, '']])), lists: {'l-log': ['log', []]},
        ...(loaded.includes('nv') ? {extensionStorage: {[ids.nv]: {version: 1, definitions}}} : {})},
      {...common, isStage: false, name: 'Hero', blocks, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false,
        rotationStyle: 'all around', broadcasts: {}, variables: {}, lists: {}, ...own}
    ],
    monitors: [], extensions: loaded.map(key => ids[key]), meta: {semver: '3.0.0', vm: '0.2.0', agent: 'cross compat'}
  };
}

const rows = {lists: {'l-rows': ['rows', ['{"price":10}', '{"price":20}']]}};
const mine = {list: 'rows', scope: 'sprite'};
const error = key => log(op(key, 'lastError'));
const sum = log(op('table', 'sum', {COLUMN: 'price'}, {}, mine));
const above = limit => anonymous('row', [op('nf', 'returnValue', {VALUE: b('operator_gt', {OPERAND1: argument('row.price'), OPERAND2: limit})})]);
const price = VALUE => op('table', 'setCell', {ROW: '1', COLUMN: 'price', VALUE}, {MODE: 'number'}, mine);

export const lists = asset => project(asset, [
  on('sum', sum, error('table')),
  on('filter', log(op('table', 'filterRows', {FN: above('15')}, {}, mine)), error('table')),
  // The error comes first, as the sum replaces it.
  on('write', price('100'), set('saved', op('table', 'lastError')), sum, log({variable: 'saved'})),
  on('reset', price('10'))
], {own: rows, loaded: ['nv', 'nf', 'table']});

const A = {NAME: 'A'};
const count = OP => log(op('observer', 'count', A, {OP}));
export const observe = asset => project(asset, [
  on('begin', op('sd', 'parseJson', {TEXT: '[1]', NAME: 'A'}), op('observer', 'start', A, {MODE: 'history'}),
    op('observer', 'bind', {...A, EVENT: 'sold:sold'}), error('observer')),
  on('add', op('sd', 'appendJson', {...A, PATH: '$', VALUE: '1'})),
  on('count', count('insert'), log(op('observer', 'active', A)), log(op('sd', 'toJson', A)), error('observer')),
  on('keep by record', op('nv', 'recordState', {}, {WHO: '_project_', STATE: 'kept:kept'}), log(op('nv', 'didLastState'))),
  on('back by record', op('nv', 'restorePrepared', {}, {STATE: 'kept:kept'}), log(op('nv', 'didLastState'))),
  on('keep by text', set('saved', op('nv', 'captureState', {}, {WHO: 'Hero'})), log(op('nv', 'didLastState'))),
  on('back by text', op('nv', 'restoreState', {TEXT: {variable: 'saved'}}), log(op('nv', 'didLastState'))),
  op('observer', 'whenChanged', {}, {NAME: 'A'}, {next: [log('changed')]}),
  op('events', 'whenReceived', {}, {EVENT: sold, N: '1'}, {next: [log('event')]})
], {loaded: ['nv', 'nf', 'sd', 'events', 'observer']});

const self = op('clones', 'self');
const hp = {VARIABLE: {menu: [ids.clones + '_menu_variables', 'variables', '{"variableId":"v-hp"}']}};
const EVENT = {menu: [ids.events + '_menu_events', 'events', sold]};
const scripts = {
  clones: on('clones', log(op('clones', 'readVariable', {...hp, REF: self})), log(op('clones', 'hasVariable', {...hp, REF: self})), error('clones'),
    log(b('operator_equals', {OPERAND1: '1', OPERAND2: '2'})),
    op('clones', 'sendTo', {EVENT: 'sold:sold', DATA: 'x', REF: self}), error('clones'), log('after')),
  events: on('events', op('events', 'send', {EVENT, DATA: 'x'}), error('events'), op('events', 'sendAndWait', {EVENT, DATA: 'x'}), error('events'),
    log(op('events', 'subscribe', {EVENT, FUNCTION: 'nothing'})), error('events'), log('after')),
  table: on('table', sum, error('table'), log(op('table', 'filterRows', {FN: 'nothing'}, {}, mine)), error('table'), log('after')),
  observer: on('observer', log(op('observer', 'hasProvider')), op('observer', 'start', A, {MODE: 'counts'}), error('observer'),
    log(op('observer', 'active', A)), count('write'), log('after'))
};
// The VM saves what an extension stores, here the symbols, only while the project has one of its blocks.
const used = op('nv', 'lastEventError');
export const missing = (asset, loaded) => project(asset, [...loaded.flatMap(key => scripts[key] ?? []), ...(loaded.includes('nv') ? [used] : [])],
  {own: {...rows, variables: {'v-hp': ['HP', 23]}}, loaded});

export const stop = asset => project(asset, [
  on('subscribe', set('handle', op('events', 'subscribe', {EVENT, FUNCTION: anonymous('event', [log('function start'), untilOpen, log('function end')])}))),
  on('send and wait', op('events', 'sendAndWait', {EVENT, DATA: 'x'}), log('sent')),
  on('send', op('events', 'send', {EVENT, DATA: 'x'})),
  on('native send and wait', op('nv', 'sendEventAndWait', {EVENT: {menu: [ids.nv + '_menu_events', 'events', sold]}, DATA: ''}), log('native sent')),
  on('direct', op('clones', 'sendTo', {EVENT: 'sold:sold', DATA: 'x', REF: self})),
  on('observe', op('sd', 'parseJson', {TEXT: '[1]', NAME: 'A'}), op('observer', 'start', A, {MODE: 'counts'}), op('observer', 'bind', {...A, EVENT: 'sold:sold'})),
  on('observing', log(op('observer', 'active', A))),
  op('events', 'whenReceived', {}, {EVENT: sold, N: '1'}, {next: [log('hat start'), untilOpen, log('hat end')]}),
  op('clones', 'whenAddressed', {}, {EVENT: sold}, {next: [log('direct start'), untilOpen, log('direct end')]}),
  op('nv', 'whenEvent', {LIMIT: '1'}, {EVENT: sold}, {body: [log('native start'), untilOpen, log('native end')]})
], {loaded: ['nv', 'nf', 'sd', 'events', 'clones', 'observer']});
