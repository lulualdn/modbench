'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ruleAllows, mavenPath, buildGameArgs } = require('../src/core/launch');

test('ruleAllows evalue les regles OS MultiMC', () => {
  assert.equal(ruleAllows(undefined, 'windows'), true);
  assert.equal(ruleAllows([{ action: 'allow', os: { name: 'osx' } }], 'windows'), false);
  assert.equal(ruleAllows([{ action: 'allow', os: { name: 'windows' } }], 'windows'), true);
  assert.equal(ruleAllows([{ action: 'allow' }, { action: 'disallow', os: { name: 'windows' } }], 'windows'), false);
});

test('mavenPath convertit les coordonnees Maven en chemin', () => {
  assert.equal(mavenPath('org.ow2.asm:asm:9.7.1'), 'org/ow2/asm/asm/9.7.1/asm-9.7.1.jar');
  assert.equal(mavenPath('org.lwjgl:lwjgl:3.3.3:natives-windows'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar');
});

test('buildGameArgs remplace les variables et gere le serveur selon la version', () => {
  const tpl = '--username ${auth_player_name} --uuid ${auth_uuid} --accessToken ${auth_access_token}';
  const vars = { auth_player_name: 'Lulu', auth_uuid: 'abc', auth_access_token: '0' };
  assert.deepEqual(buildGameArgs(tpl, vars, 'play.e4mc.link:25565', '1.21.1'), [
    '--username', 'Lulu', '--uuid', 'abc', '--accessToken', '0', '--quickPlayMultiplayer', 'play.e4mc.link:25565',
  ]);
  assert.deepEqual(buildGameArgs(tpl, vars, 'play.e4mc.link:25577', '1.12.2'), [
    '--username', 'Lulu', '--uuid', 'abc', '--accessToken', '0', '--server', 'play.e4mc.link', '--port', '25577',
  ]);
});
