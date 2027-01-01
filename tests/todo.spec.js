// @ts-check
import { test, expect } from '@playwright/test';

// 日付に依存する表示（今日・明日・期限切れ）を安定させるため、時刻を固定する
const NOW = new Date('2027-01-10T10:00:00+09:00'); // 2027/1/10(日)

/** @param {import('@playwright/test').Page} page */
const newTodoInput = (page) => page.getByRole('textbox', { name: '新しいタスク' });
/** @param {import('@playwright/test').Page} page */
const todoItems = (page) => page.getByTestId('todo-item');
/** @param {import('@playwright/test').Page} page @param {string} title */
const todoItem = (page, title) => todoItems(page).filter({ hasText: title });

/**
 * @param {import('@playwright/test').Page} page
 * @param {...string} titles
 */
async function addTodos(page, ...titles) {
  for (const title of titles) {
    await newTodoInput(page).fill(title);
    await newTodoInput(page).press('Enter');
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
});

test.describe('表示', () => {
  test('初期状態では空のメッセージと今日の日付が出る', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Todo' })).toBeVisible();
    await expect(page.locator('#today')).toHaveText(/2027年1月10日/);
    await expect(page.getByText('タスクはまだありません')).toBeVisible();
    await expect(newTodoInput(page)).toBeFocused();
  });
});

test.describe('追加', () => {
  test('Enter でタスクを追加でき、入力欄が空に戻る', async ({ page }) => {
    await addTodos(page, '牛乳を買う');
    await expect(todoItems(page)).toHaveText(['牛乳を買う']);
    await expect(newTodoInput(page)).toHaveValue('');
    await expect(newTodoInput(page)).toBeFocused();
    await expect(page.getByText('残り 1 件')).toBeVisible();
    await expect(page).toHaveTitle('(1) Todo');
  });

  test('「追加」ボタンでも追加でき、追加した順に並ぶ', async ({ page }) => {
    for (const title of ['洗濯', '掃除', '料理']) {
      await newTodoInput(page).fill(title);
      await page.getByRole('button', { name: '追加' }).click();
    }
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除', '料理']);
  });

  test('空白（全角スペース含む）だけのタスクは追加されない', async ({ page }) => {
    await newTodoInput(page).fill('  　 ');
    await newTodoInput(page).press('Enter');
    await expect(todoItems(page)).toHaveCount(0);
    await expect(page.getByText('タスクはまだありません')).toBeVisible();
  });

  test('前後の空白は取り除かれる', async ({ page }) => {
    await addTodos(page, '　  本を返す  ');
    await expect(todoItems(page)).toHaveText(['本を返す']);
  });

  test('HTML は実行されず、文字列のまま表示される', async ({ page }) => {
    const title = '<img src=x onerror="window.__xss = true">';
    await addTodos(page, title);
    await expect(todoItems(page)).toHaveText([title]);
    expect(await page.evaluate(() => /** @type {any} */ (window).__xss)).toBeUndefined();
  });
});

test.describe('完了', () => {
  test('チェックで完了・未完了を切り替えられ、件数と進捗が更新される', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除');
    const checkbox = page.getByRole('checkbox', { name: '洗濯' });

    await checkbox.check();
    await expect(todoItem(page, '洗濯')).toHaveClass(/completed/);
    await expect(page.getByText('残り 1 件')).toBeVisible();
    await expect(page.getByText('1 / 2 完了')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: '完了率' })).toHaveAttribute('aria-valuenow', '50');

    await checkbox.uncheck();
    await expect(todoItem(page, '洗濯')).not.toHaveClass(/completed/);
    await expect(page.getByText('残り 2 件')).toBeVisible();
  });

  test('「すべて完了」で一括切り替えでき、一部完了なら中間状態になる', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除', '料理');
    const toggleAll = page.getByRole('checkbox', { name: 'すべて完了' });

    await page.getByRole('checkbox', { name: '掃除' }).check();
    await expect(toggleAll).toHaveJSProperty('indeterminate', true);

    await toggleAll.check();
    for (const name of ['洗濯', '掃除', '料理']) {
      await expect(page.getByRole('checkbox', { name })).toBeChecked();
    }
    await expect(page.getByText('残り 0 件')).toBeVisible();

    await toggleAll.uncheck();
    for (const name of ['洗濯', '掃除', '料理']) {
      await expect(page.getByRole('checkbox', { name })).not.toBeChecked();
    }
  });
});

test.describe('編集', () => {
  test('ダブルクリックで編集し、Enter で保存できる', async ({ page }) => {
    await addTodos(page, '牛乳を買う');
    await todoItems(page).getByText('牛乳を買う').dblclick();

    const input = page.getByRole('textbox', { name: 'タスク名' });
    await expect(input).toBeFocused();
    await input.fill('豆乳を買う');
    await input.press('Enter');

    await expect(todoItems(page)).toHaveText(['豆乳を買う']);
    // 編集後は「編集」ボタンにフォーカスが戻る
    await expect(todoItem(page, '豆乳を買う').getByRole('button', { name: /編集/ })).toBeFocused();
  });

  test('Esc で編集をキャンセルできる', async ({ page }) => {
    await addTodos(page, '牛乳を買う');
    await todoItems(page).getByText('牛乳を買う').dblclick();
    const input = page.getByRole('textbox', { name: 'タスク名' });
    await input.fill('書きかけ');
    await input.press('Escape');
    await expect(todoItems(page)).toHaveText(['牛乳を買う']);
  });

  test('フォーカスを外すと保存される', async ({ page }) => {
    await addTodos(page, '洗濯');
    await todoItems(page).getByText('洗濯').dblclick();
    await page.getByRole('textbox', { name: 'タスク名' }).fill('洗濯物をたたむ');
    await page.getByRole('heading', { name: 'Todo' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯物をたたむ']);
  });

  test('編集ボタンから期限を設定・解除できる', async ({ page }) => {
    await addTodos(page, '洗濯');
    const item = todoItem(page, '洗濯');

    await item.getByRole('button', { name: /編集/ }).click();
    await page.getByLabel('期限', { exact: true }).fill('2027-02-01');
    await page.getByRole('button', { name: '保存' }).click();
    await expect(item).toContainText('期限 2/1(月)');

    await item.getByRole('button', { name: /編集/ }).click();
    await page.getByLabel('期限', { exact: true }).fill('');
    await page.getByRole('button', { name: '保存' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯']);
  });

  test('名前を空にして保存すると削除され、元に戻せる', async ({ page }) => {
    await addTodos(page, '洗濯');
    await todoItems(page).getByText('洗濯').dblclick();
    const input = page.getByRole('textbox', { name: 'タスク名' });
    await input.fill('');
    await input.press('Enter');

    await expect(todoItems(page)).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('「洗濯」を削除しました');
    await page.getByRole('button', { name: '元に戻す' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯']);
  });
});

test.describe('削除', () => {
  test('削除して「元に戻す」で元の位置に復元できる', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除', '料理');
    await todoItem(page, '掃除').getByRole('button', { name: /削除/ }).click();

    await expect(todoItems(page)).toHaveText(['洗濯', '料理']);
    await expect(page.getByRole('status')).toContainText('「掃除」を削除しました');

    await page.getByRole('button', { name: '元に戻す' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除', '料理']);
    await expect(page.getByRole('status')).toBeHidden();
  });

  test('「元に戻す」は一定時間で消える', async ({ page }) => {
    await addTodos(page, '洗濯');
    await todoItem(page, '洗濯').getByRole('button', { name: /削除/ }).click();
    await expect(page.getByRole('status')).toBeVisible();
    await expect(page.getByRole('status')).toBeHidden({ timeout: 10_000 });
  });

  test('完了済みをまとめて削除でき、元に戻せる', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除', '料理');
    await page.getByRole('checkbox', { name: '洗濯' }).check();
    await page.getByRole('checkbox', { name: '料理' }).check();

    const clearButton = page.getByRole('button', { name: '完了済みを削除' });
    await clearButton.click();
    await expect(todoItems(page)).toHaveText(['掃除']);
    await expect(page.getByRole('status')).toContainText('2 件削除しました');
    await expect(clearButton).toBeHidden();

    await page.getByRole('button', { name: '元に戻す' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除', '料理']);
  });
});

test.describe('絞り込み', () => {
  test('すべて / 未完了 / 完了済みを切り替えられ、URL に反映される', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除', '料理');
    await page.getByRole('checkbox', { name: '掃除' }).check();

    await page.getByRole('link', { name: '未完了' }).click();
    await expect(page).toHaveURL(/#\/active$/);
    await expect(page.getByRole('link', { name: '未完了' })).toHaveAttribute('aria-current', 'page');
    await expect(todoItems(page)).toHaveText(['洗濯', '料理']);

    await page.getByRole('link', { name: '完了済み' }).click();
    await expect(page).toHaveURL(/#\/completed$/);
    await expect(todoItems(page)).toHaveText(['掃除']);

    await page.getByRole('link', { name: 'すべて' }).click();
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除', '料理']);
  });

  test('未完了の表示で完了にすると一覧から消え、該当なしのメッセージが出る', async ({ page }) => {
    await addTodos(page, '洗濯');
    await page.getByRole('link', { name: '未完了' }).click();
    // 完了にした瞬間に一覧から消えるので、状態を確認する check() ではなく click() を使う
    await page.getByRole('checkbox', { name: '洗濯' }).click();
    await expect(todoItems(page)).toHaveCount(0);
    await expect(page.getByText('未完了のタスクはありません')).toBeVisible();
  });

  test('URL のハッシュで絞り込んだ状態を直接開ける', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除');
    await page.getByRole('checkbox', { name: '洗濯' }).check();
    await page.goto('/#/completed');
    await expect(todoItems(page)).toHaveText(['洗濯']);
  });

  test('完了済みの表示で追加すると「すべて」に切り替わる', async ({ page }) => {
    await addTodos(page, '洗濯');
    await page.getByRole('link', { name: '完了済み' }).click();
    await addTodos(page, '掃除');
    await expect(page).toHaveURL(/#\/$/);
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除']);
  });
});

test.describe('期限', () => {
  test('期限切れ・今日・明日が分かるように表示される', async ({ page }) => {
    const dueInput = page.getByLabel('期限（任意）');
    const cases = [
      ['レポート提出', '2027-01-05'],
      ['歯医者', '2027-01-10'],
      ['買い出し', '2027-01-11'],
      ['旅行の予約', '2028-03-01'],
    ];
    for (const [title, due] of cases) {
      await newTodoInput(page).fill(title);
      await dueInput.fill(due);
      await newTodoInput(page).press('Enter');
    }

    await expect(todoItem(page, 'レポート提出')).toContainText('期限切れ 1/5(火)');
    await expect(todoItem(page, 'レポート提出').locator('.todo-due')).toHaveClass(/overdue/);
    await expect(todoItem(page, '歯医者')).toContainText('期限 今日');
    await expect(todoItem(page, '歯医者').locator('.todo-due')).toHaveClass(/due-today/);
    await expect(todoItem(page, '買い出し')).toContainText('期限 明日');
    await expect(todoItem(page, '旅行の予約')).toContainText('期限 2028/3/1(水)');
    await expect(dueInput).toHaveValue('');
  });

  test('完了したタスクは期限切れとして強調されない', async ({ page }) => {
    await newTodoInput(page).fill('レポート提出');
    await page.getByLabel('期限（任意）').fill('2027-01-05');
    await newTodoInput(page).press('Enter');

    await page.getByRole('checkbox', { name: 'レポート提出' }).check();
    const due = todoItem(page, 'レポート提出').locator('.todo-due');
    await expect(due).toHaveText('期限 1/5(火)');
    await expect(due).not.toHaveClass(/overdue/);
  });
});

test.describe('保存', () => {
  test('再読み込みしてもタスクと完了状態が残る', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除');
    await page.getByRole('checkbox', { name: '洗濯' }).check();
    await page.reload();
    await expect(todoItems(page)).toHaveText(['洗濯', '掃除']);
    await expect(page.getByRole('checkbox', { name: '洗濯' })).toBeChecked();
  });

  test('保存データが壊れていても起動できる', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('tod.todos.v1', '{壊れたJSON'));
    await page.reload();
    await expect(page.getByText('タスクはまだありません')).toBeVisible();
    await addTodos(page, '洗濯');
    await expect(todoItems(page)).toHaveText(['洗濯']);
  });

  test('別のタブでの変更が同期される', async ({ page, context }) => {
    const other = await context.newPage();
    await other.goto('/');

    await addTodos(page, '洗濯');
    await expect(todoItems(other)).toHaveText(['洗濯']);

    await other.getByRole('checkbox', { name: '洗濯' }).check();
    await expect(page.getByRole('checkbox', { name: '洗濯' })).toBeChecked();
  });
});

test.describe('キーボード操作', () => {
  test('Space で完了を切り替えてもフォーカスが保たれる', async ({ page }) => {
    await addTodos(page, '洗濯');
    const checkbox = page.getByRole('checkbox', { name: '洗濯' });
    await checkbox.focus();
    await page.keyboard.press('Space');
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeFocused();
  });

  test('削除すると次のタスクの削除ボタンにフォーカスが移る', async ({ page }) => {
    await addTodos(page, '洗濯', '掃除', '料理');
    await todoItem(page, '掃除').getByRole('button', { name: /削除/ }).focus();
    await page.keyboard.press('Enter');
    await expect(todoItems(page)).toHaveText(['洗濯', '料理']);
    await expect(todoItem(page, '料理').getByRole('button', { name: /削除/ })).toBeFocused();
  });

  test('最後のタスクを削除すると入力欄にフォーカスが戻る', async ({ page }) => {
    await addTodos(page, '洗濯');
    await todoItem(page, '洗濯').getByRole('button', { name: /削除/ }).focus();
    await page.keyboard.press('Enter');
    await expect(newTodoInput(page)).toBeFocused();
  });
});
