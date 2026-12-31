import {roles} from './project.mjs';
import * as values from 'packages/named-values-public/lib-module/bundle-module.js';
import * as clones from 'packages/turbowarp-clones/lib-module/bundle-module.js';
import * as events from 'packages/turbowarp-events/lib-module/bundle-module.js';
import * as table from 'packages/turbowarp-table/lib-module/bundle-module.js';
import * as observer from 'packages/turbowarp-data-observer/lib-module/bundle-module.js';
import * as ui from 'packages/turbowarp-chat-ui/lib-module/bundle-module.js';
import * as chat from 'packages/turbowarp-chat/lib-module/bundle-module.js';
import * as model from 'packages/turbowarp-table/node_modules/@kubohiroya/turbowarp-plus-editor-variable-table/dist/model.js';
import * as trace from 'packages/turbowarp-data-observer/node_modules/@kubohiroya/turbowarp-algorithm-trace/dist/index.js';
import * as data from 'packages/turbowarp-data-observer/node_modules/@kubohiroya/turbowarp-structured-data/lib-module/src/bundle-module.js';
import {installHostServices} from 'loader/host-services.js';
import {projectExtensions} from 'loader/project-extensions.js';
import BlockType from 'vm/extension-support/block-type.js';
import ArgumentType from 'vm/extension-support/argument-type.js';
import Cast from 'vm/util/cast.js';

export function install(vm, {language, indexed, keys}) {
  let configured = false;
  installHostServices(vm, keys ? {get indexedTargetMembership() {
    configured = true;
    return indexed;
  }} : undefined);
  if (keys && !configured) throw Error('Loader did not configure target membership on first connection');
  const runtime = vm.runtime;
  if (!runtime.getThreadExecutionPort) throw Error('This project requires the Plus thread execution port');
  // Count actual starts, including any accidental duplicate whose data could be overwritten.
  const starts = [];
  if (keys) {
    const port = runtime.getThreadExecutionPort();
    const probe = {...port, startScript(id, target) {
      const thread = port.startScript(id, target);
      const hat = target.blocks.getBlock(id).opcode;
      starts.push([hat, target.isStage ? 'stage' : target.isOriginal ? 'original' : target.variables.role.value, !!thread.isCompiled]);
      return thread;
    }};
    runtime.getThreadExecutionPort = () => probe;
  }
  const manager = vm.extensionManager;
  const scratch = {vm, BlockType, ArgumentType, Cast, extensions: {unsandboxed: true},
    translate: Object.assign(m => typeof m === 'string' ? m : m.default, {language, setup() {}})};
  const register = ext => {
    const id = ext.getInfo().id;
    const service = manager._registerInternalExtension(ext);
    manager._loadedExtensions.set(id, service);
    return ext;
  };
  const named = register(values.createExtension(scratch));
  register(events.createExtension(scratch));
  const clonesExtension = register(clones.createExtension(scratch));
  const lists = table.createScratchLists(model, runtime, named);
  const tables = register(table.createExtension(scratch, undefined, lists));
  const source = data.createExtension(scratch);
  register(observer.createExtension(scratch, observer.createScratchObserver(trace, runtime, source)));
  register(ui.createExtension(scratch));
  register(chat.createExtension(scratch, chat.createProjectChat()));
  let previous = [];
  return {
    save: json => projectExtensions(vm, json, false, new Set()),
    inspect() {
      const owner = runtime.targets.find(t => !t.isStage && t.isOriginal);
      const instances = runtime.targets.filter(t => !t.isOriginal);
      const stage = runtime.getTargetForStage();
      const service = runtime[clones.CLONES_PORT];
      const api = service.forTarget(stage);
      const sprite = {ownerId: owner.id};
      const variable = {...sprite, variableId: 'hp'};
      const clone = keys ? instances.find(t => t.variables.role.value === '太郎') : instances[0];
      const self = service.forTarget(clone);
      const ref = self.self();
      const read = () => ({health: api.readVariable(ref, variable), hasHP: api.hasVariable(ref, variable),
        variables: api.listVariables(ref)});
      const details = {owner: owner.id, count: instances.length, original: owner.variables.hp.value, ...read(),
        menus: [clonesExtension.variableItems(stage.id)[0].value, tables.getLists()[0].value]};
      if (keys) {
        details.extension = clonesExtension.getInfo().name;
        details.starts = starts.splice(0);
        details.invalidated = previous.map(old => api.read(old));
        previous = instances.map(t => service.forTarget(t).self());
        details.keys = roles.map(role => api.getByKey(sprite, role)).map(result =>
          result.ok ? api.read(result.value).value.name : result.code);
        // Compare exactly the same clone before, during and after registration.
        details.registered = self.registerKey(roles[1]).ok && api.getByKey(sprite, roles[1]).value === ref;
        details.during = read();
        details.released = self.unregisterKey().ok && api.hasKey(sprite, roles[1]).value === false;
        details.after = read();
      }
      return details;
    }
  };
}
