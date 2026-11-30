'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Handlebars = require('handlebars');

const template = fs.readFileSync(path.join(__dirname, '../src/templates/backend/controller.hbs'), 'utf8');

test.each(['create', 'update', 'remove'].flatMap(operation =>
  [['23503', 'FOREIGN_KEY_VIOLATION'], ['23505', 'UNIQUE_VIOLATION']]
    .map(([sqlstate, code]) => [operation, sqlstate, code])))(
  '%s sanitizes PostgreSQL %s', async (operation, sqlstate, code) => {
    const error = Object.assign(new Error('private message'), {
      code: sqlstate, detail: 'private value', constraint: 'private_constraint'
    });
    const service = { [operation]: jest.fn(async () => { throw error; }) };
    const module = { exports: {} };
    const source = Handlebars.compile(template)({
      names: { moduleName: 'items' }, primaryKeyInfo: { isComposite: false }
    });
    new Function('require', 'module', source)(() => service, module);
    const reply = { code: jest.fn().mockReturnThis(), send: jest.fn().mockReturnThis() };
    await module.exports[operation]({ headers: {}, params: { id: 'id' },
      body: {}, user: { id: 'user', organization_id: 'org' } }, reply);
    expect(reply.code).toHaveBeenCalledWith(409);
    const payload = reply.send.mock.calls[0][0];
    expect(payload).toEqual({ error: 'CONFLICT', code, message: expect.any(String) });
    expect(JSON.stringify(payload)).not.toContain('private');
    expect(service[operation]).toHaveBeenCalledTimes(1);
  });
