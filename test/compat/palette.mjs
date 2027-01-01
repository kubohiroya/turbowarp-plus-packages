// #429 / #447 / #453: start with a new project. No fixture JSON or synthetic VM blocks.
import assert from 'node:assert/strict';

const clones = 'kubohiroyaactors';
const reader = clones + '_readVariable';

async function switchPalette(page, name) {
  await page.getByText('▼', {exact: true}).first().click();
  await page.getByText('ブロックパレットを切り替える', {exact: true}).hover();
  await page.getByText(name, {exact: true}).filter({visible: true}).click();
}

async function createVariables(page) {
  await switchPalette(page, '標準');
  for (const name of ['HP', 'MP']) {
    await page.locator('.scratchCategoryId-variables').click();
    await page.getByText('変数を作る', {exact: true}).filter({visible: true}).click();
    await page.locator('input[name="新しい変数名:"]').fill(name);
    await page.locator('input[value="local"]').check();
    await page.getByRole('button', {name: 'OK', exact: true}).click();
    await page.waitForFunction(name => Object.values(vm.editingTarget.variables).some(v => v.name === name), name);
  }
  await switchPalette(page, '機能拡張');
}

async function drag(page, type, offset) {
  await page.evaluate(type => {
    const flyout = ScratchBlocks.getMainWorkspace().getFlyout();
    const b = flyout.getWorkspace().getTopBlocks().find(b => b.type === type);
    flyout.setScrollPos(Math.max(0, b.getRelativeToSurfaceXY().y - 40));
  }, type);
  const source = page.locator('.blocklyFlyout [data-id="' + type + '"]');
  await source.waitFor({state: 'visible'});
  const pos = await source.boundingBox();
  const surface = await page.locator('.blocklySvg').first().boundingBox();
  await page.mouse.move(pos.x + 12, pos.y + 12);
  await page.mouse.down();
  await page.mouse.move(pos.x + 42, pos.y + 12, {steps: 3});
  await page.mouse.move(surface.x + surface.width * 0.82, surface.y + 380, {steps: 6});
  await page.mouse.up();
  await page.waitForFunction(type =>
    ScratchBlocks.getMainWorkspace().getTopBlocks().some(b => b.type === type), type);
  // Arrange blocks after dropping so the next drag cannot snap into an earlier block.
  await page.evaluate(({type, offset}) => {
    const b = ScratchBlocks.getMainWorkspace().getTopBlocks().find(b => b.type === type);
    const {x, y} = b.getRelativeToSurfaceXY();
    b.moveBy(40 - x, (type.endsWith('_readVariable') ? 80 : 230 + offset * 150) - y);
  }, {type, offset});
}

async function place(page, id, stage) {
  const category = page.locator('.scratchCategoryId-' + id);
  await category.click();
  await page.waitForFunction(id => {
    const blocks = ScratchBlocks.getMainWorkspace().getFlyout().getWorkspace().getTopBlocks();
    return blocks.length && blocks.every(b => b.type.startsWith(id + '_'));
  }, id);
  const {expected, shown, count} = await page.evaluate(({id, stage}) => {
    const w = ScratchBlocks.getMainWorkspace();
    const category = vm.runtime._blockInfo.find(item => item.id === id);
    const expected = category.blocks.map(b => b.info).filter(b => b?.opcode && !b.hideFromPalette &&
      (!b.filter || b.filter.includes(stage ? 'stage' : 'sprite'))).map(b => id + '_' + b.opcode);
    const shown = w.getFlyout().getWorkspace().getTopBlocks().map(b => b.type);
    return {expected, shown, count: w.getTopBlocks().length};
  }, {id, stage});
  assert.deepEqual([...shown].sort(), expected.sort(), id);
  const added = stage ? shown.filter(t => t === clones + '_whenChanged') : shown;
  assert(added.length > 0);
  for (const [i, type] of added.entries()) {
    if (i) await category.click();
    await drag(page, type, count + i);
  }
  console.log({id, stage, added: added.length});
  return added;
}

async function selectVariable(page, name) {
  const {x, y, width, height} = await page.evaluate(reader => {
    const block = ScratchBlocks.getMainWorkspace().getTopBlocks().find(b => b.type === reader);
    return block.getInputTargetBlock('VARIABLE').getSvgRoot().getBoundingClientRect().toJSON();
  }, reader);
  await page.mouse.click(x + width - 10, y + height / 2);
  await page.locator('.goog-menuitem-content').filter({hasText: ' / ' + name}).click();
  await page.waitForFunction(({reader, name}) => {
    const {blocks, variables} = vm.editingTarget;
    const block = blocks.getScripts().map(id => blocks.getBlock(id)).find(b => b.opcode === reader);
    const value = blocks.getBlock(block.inputs.VARIABLE.block).fields.variables.value;
    return value && variables[JSON.parse(value).variableId]?.name === name;
  }, {reader, name});
}

export async function palette(page, ids, save, open, Zip) {
  await createVariables(page);
  assert(ids.has(clones));
  const sprite = await place(page, clones, false);
  await selectVariable(page, 'MP');
  for (const id of ids) if (id !== clones) sprite.push(...await place(page, id, false));
  await page.waitForFunction(n => vm.editingTarget.blocks.getScripts().length === n, sprite.length);
  await page.getByText('ステージ', {exact: true}).click();
  await page.waitForFunction(() => vm.editingTarget.isStage);
  await switchPalette(page, '機能拡張');
  const stage = await place(page, clones, true);
  assert.deepEqual(stage, [clones + '_whenChanged']);
  await page.waitForFunction(() => vm.editingTarget.blocks.getScripts().length === 1);
  const verify = async (bytes, name) => {
    const zip = await Zip.loadAsync(bytes);
    const {targets} = JSON.parse(await zip.file('project.json').async('string'));
    assert.equal(targets.length, 2);
    assert.equal(targets.filter(t => t.isStage).length, 1);
    const owner = targets.find(t => !t.isStage);
    for (const t of targets) {
      const opcodes = Object.values(t.blocks).filter(b => b.topLevel).map(b => b.opcode);
      assert.deepEqual(opcodes.sort(), (t.isStage ? stage : sprite).slice().sort());
    }
    const read = Object.values(owner.blocks).find(b => b.opcode === reader);
    const menu = owner.blocks[read.inputs.VARIABLE[1]];
    const {variableId} = JSON.parse(menu.fields.variables[0]);
    assert.equal(owner.variables[variableId][0], name);
    return variableId;
  };
  const bytes = await save(page);
  const mp = await verify(bytes, 'MP');
  const child = await open(page, bytes, () => globalThis.vm?.runtime?.targets.some(t =>
    !t.isStage && t.blocks.getScripts().some(id => t.blocks.getBlock(id)?.opcode === 'kubohiroyaactors_readVariable')));
  assert.equal(await verify(await save(child), 'MP'), mp);
  if (await child.evaluate(() => vm.editingTarget.isStage)) {
    await child.getByText('スプライト1', {exact: true}).filter({visible: true}).first().click();
    await child.waitForFunction(() => !vm.editingTarget.isStage);
  }
  await selectVariable(child, 'HP');
  assert.notEqual(await verify(await save(child), 'HP'), mp);
  console.log({sprite: sprite.length, stage: stage.length, selection: 'MP → SB3 → HP'});
}
