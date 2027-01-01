// Real VM blocks for the projects of these tests, from small trees.

/** {op, inputs, fields, body, next, mutation}. Strings are typed in. `list` is the list of a Table block. */
export const b = (op, inputs = {}, fields = {}, more = {}) => ({op, inputs, fields, ...more});

/** Variables have the id `v-` and their name, and lists `l-` and their name. */
export function builder() {
  const blocks = {};
  let made = 0;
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
      blocks[menu] = {opcode: 'kubohiroyatable_menu_lists', next: null, parent: id, inputs: {}, shadow: true, topLevel: false,
        fields: {lists: [JSON.stringify({listId: 'l-' + node.list, scope: node.scope ?? 'stage'}), null]}};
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
  return {blocks, place};
}
