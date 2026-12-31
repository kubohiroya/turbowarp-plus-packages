import * as values from 'packages/named-values-public/lib-module/bundle-module.js';
import * as actors from 'packages/turbowarp-actors/lib-module/bundle-module.js';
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

export function install(vm) {
  installHostServices(vm);
  const runtime = vm.runtime;
  if (!runtime.getThreadExecutionPort) throw Error('This project requires the Plus thread execution port');
  const manager = vm.extensionManager;
  const scratch = {vm, BlockType, ArgumentType, Cast, extensions: {unsandboxed: true},
    translate: Object.assign(m => typeof m === 'string' ? m : m.default, {language: 'en', setup() {}})};
  const register = ext => {
    const id = ext.getInfo().id;
    const service = manager._registerInternalExtension(ext);
    manager._loadedExtensions.set(id, service);
    return ext;
  };
  const named = register(values.createExtension(scratch));
  register(events.createExtension(scratch));
  const actor = register(actors.createExtension(scratch));
  const lists = table.createScratchLists(model, runtime, named);
  const tables = register(table.createExtension(scratch, undefined, lists));
  const source = data.createExtension(scratch);
  register(observer.createExtension(scratch, observer.createScratchObserver(trace, runtime, source)));
  register(ui.createExtension(scratch));
  register(chat.createExtension(scratch, chat.createProjectChat()));
  return {
    save: json => projectExtensions(vm, json, false, new Set()),
    inspect() {
      const owner = runtime.targets.find(t => !t.isStage && t.isOriginal);
      const clone = runtime.targets.find(t => !t.isOriginal);
      const stage = runtime.getTargetForStage();
      const service = runtime[actors.ACTORS_PORT];
      const ref = service.forTarget(clone).self();
      const read = () => service.forTarget(stage).readVariable(ref, {ownerId: owner.id, variableId: 'hp'});
      const menus = [actor.variableItems(stage.id)[0].value, tables.getLists()[0].value];
      const health = read();
      values.setVariablePublic(runtime, owner.id, 'hp', false);
      const revoked = read();
      const privateItem = actor.variableItems(stage.id)[0].value;
      values.setVariablePublic(runtime, owner.id, 'hp', true);
      return {owner: owner.id, menus, health, revoked, privateItem, original: owner.variables.hp.value};
    }
  };
}
