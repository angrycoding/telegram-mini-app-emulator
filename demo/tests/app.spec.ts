import { expect, test, type Telegram } from 'telegram-mini-app-emulator/playwright';

const addHabit = async ({ app, mainButton }: Telegram, name: string) => {
	await mainButton.click();
	await app.getByLabel('Name').fill(name);
	await expect(mainButton).toHaveText('Save');
	await mainButton.click();
	await expect(app.getByRole('link', { name })).toBeVisible();
};

test('adds a habit and keeps it after a restart', async ({ telegram }) => {
	const app = await telegram.open('/');
	await expect(telegram.mainButton).toHaveText('Add habit');
	await addHabit(telegram, 'Stretch');
	await app.getByRole('button', { name: 'Done today: Stretch' }).click();
	await expect(app.getByText('All done for today')).toBeVisible();

	await telegram.open('/');
	await expect(app.getByRole('button', { name: 'Done today: Stretch' })).toHaveAttribute('aria-pressed', 'true');
});

test('Back returns to the list and then disappears', async ({ telegram }) => {
	const app = await telegram.open('/');
	await expect(telegram.backButton).toBeHidden();
	await addHabit(telegram, 'Stretch');
	await app.getByRole('link', { name: 'Stretch' }).click();
	await expect(app.getByText('Streak')).toBeVisible();
	await telegram.pressBack();
	await expect(app.getByRole('link', { name: 'Stretch' })).toBeVisible();
	await expect(telegram.backButton).toBeHidden();
});

test('Back asks before dropping unsaved changes', async ({ telegram }) => {
	const app = await telegram.open('/');
	await telegram.mainButton.click();
	await app.getByLabel('Name').fill('Stretch');
	await telegram.pressBack();
	await telegram.popup.getByRole('button', { name: 'Cancel' }).click();
	await expect(app.getByLabel('Name')).toHaveValue('Stretch');
	await telegram.pressBack();
	await telegram.popup.getByRole('button', { name: 'Discard' }).click();
	await expect(app.getByText('Start with one small habit')).toBeVisible();
});

test('the field stays visible above the keyboard', async ({ telegram }) => {
	const app = await telegram.open('/', { device: 'pixel8' });
	await telegram.mainButton.click();
	const field = app.getByLabel('Name');
	await telegram.openKeyboard(field);
	await expect(field).toBeInViewport({ ratio: 1 });
	await telegram.closeKeyboard();
	await expect(telegram.keyboard).toBeHidden();
});

test('follows the theme and the safe area', async ({ telegram }) => {
	const app = await telegram.open('/', { theme: 'light' });
	const body = app.locator('body');
	await expect(body).toHaveCSS('background-color', 'rgb(239, 239, 244)');
	await telegram.setTheme('dark');
	await expect(body).toHaveCSS('background-color', 'rgb(28, 28, 29)');

	await telegram.setSafeArea({ bottom: 40 });
	await expect(app.locator('main')).toHaveCSS('padding-bottom', '64px');
});
