import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createNewChatSession,
  deriveSessionTitleFromText,
  appendMessageToSession,
  upsertChatSession,
  deleteChatSession,
  formatFriendlyModelBadge,
} from './aiChatHistory.ts';

describe('aiChatHistory multi-thread session management', () => {
  it('creates a clean session and derives title strictly from the first user message', () => {
    const session = createNewChatSession('Wings Gemini', 'Wings Built-In');
    assert.equal(session.title, 'New Conversation');
    assert.equal(session.messages.length, 1);
    assert.equal(session.messages[0].role, 'assistant');

    const afterUser1 = appendMessageToSession(session, {
      id: 'u1',
      role: 'user',
      text: 'Draft a formal quotation for Apex Logistics with 200 pairs of nitrile gloves',
      createdAt: '2026-05-01T10:00:00.000Z',
    });
    assert.equal(afterUser1.title, 'Draft a formal quotation for Apex Logistics w…');
    assert.equal(afterUser1.messages.length, 2);

    const afterAssistant1 = appendMessageToSession(afterUser1, {
      id: 'a1',
      role: 'assistant',
      text: 'Great! Pick a client below.',
      createdAt: '2026-05-01T10:00:05.000Z',
      providerUsed: 'anthropic',
      modelUsed: 'claude-sonnet-4-5',
      modelLabel: 'Claude Sonnet 4.5',
    });
    assert.equal(afterAssistant1.lastModelLabel, 'Claude Sonnet 4.5');
    assert.equal(afterAssistant1.lastProviderLabel, 'anthropic');

    // Second user message must NOT overwrite the established session title
    const afterUser2 = appendMessageToSession(afterAssistant1, {
      id: 'u2',
      role: 'user',
      text: 'Actually add 500 more pairs',
      createdAt: '2026-05-01T10:01:00.000Z',
    });
    assert.equal(afterUser2.title, afterUser1.title);
  });

  it('upserts sessions in reverse chronological order and deletes cleanly', () => {
    const s1 = {
      ...createNewChatSession(),
      id: 'chat_1',
      title: 'Older Quote',
      updatedAt: '2026-05-01T08:00:00.000Z',
    };
    const s2 = {
      ...createNewChatSession(),
      id: 'chat_2',
      title: 'Newer Notice',
      updatedAt: '2026-05-01T09:00:00.000Z',
    };

    const list1 = upsertChatSession([s1], s2);
    assert.deepEqual(
      list1.map((s) => s.id),
      ['chat_2', 'chat_1']
    );

    const updatedS1 = { ...s1, updatedAt: '2026-05-01T10:30:00.000Z' };
    const list2 = upsertChatSession(list1, updatedS1);
    assert.deepEqual(
      list2.map((s) => s.id),
      ['chat_1', 'chat_2']
    );

    const afterDelete = deleteChatSession(list2, 'chat_1');
    assert.deepEqual(
      afterDelete.map((s) => s.id),
      ['chat_2']
    );
  });

  it('derives tidy titles and formats accurate provider/model badges', () => {
    assert.equal(deriveSessionTitleFromText('   '), 'New Conversation');
    assert.equal(deriveSessionTitleFromText('  Price inquiry  '), 'Price inquiry');

    assert.equal(formatFriendlyModelBadge('wings-default', 'gemini-4-hydrogen'), 'Gemini 4 Hydrogen');
    assert.equal(formatFriendlyModelBadge('wings-default', 'gemini-4-live'), 'Gemini 4 Live');
    assert.equal(formatFriendlyModelBadge(undefined, undefined), 'Gemini 4 Hydrogen');
    assert.equal(formatFriendlyModelBadge('anthropic', 'claude-sonnet-4-5'), 'Claude Sonnet 4.5');
    assert.equal(formatFriendlyModelBadge('openai', 'gpt-4o'), 'GPT-4o');
    assert.equal(formatFriendlyModelBadge('groq', 'llama-3.3-70b-versatile'), 'Llama 3.3 70B');
    assert.equal(
      formatFriendlyModelBadge('openai', 'custom-fine-tune-v2'),
      'Openai · custom-fine-tune-v2'
    );
  });
});
