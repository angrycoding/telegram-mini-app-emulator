import { useEffect, useState, type CSSProperties } from 'react';
import { Link, back, navigate, useBackHandler, useParams } from 'glidestack';
import { COLORS, EMOJI, IDEAS, bestStreak, countDays, dayOf, load, newId, remove, save, streak, today, toggle, useStore, type Habit } from './habits';
import { confirmLoss, guardClosing, haptic, inTelegram, lang, tr, useMainButton } from './telegram';

const tint = (color: string) => ({ '--tint': color }) as CSSProperties;
const format = (date: Date, options: Intl.DateTimeFormatOptions) => {
	const text = new Intl.DateTimeFormat(lang, options).format(date);
	return text[0].toUpperCase() + text.slice(1);
};
/** Telegram draws its own Back button in the header */
const BackLink = () => (inTelegram ? null : <button className="back" onClick={() => back()}>← {tr('Back', 'Назад')}</button>);

/** The day changes while the app stays open */
const useToday = () => {
	const [day, setDay] = useState(today);
	useEffect(() => {
		const check = () => setDay(today());
		const timer = setInterval(check, 30_000);
		document.addEventListener('visibilitychange', check);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', check);
		};
	}, []);
	return day;
};

const Check = ({ habit, day }: { habit: Habit; day: number }) => {
	const done = habit.days.includes(day);
	return (
		<button
			className="check"
			aria-pressed={done}
			aria-label={tr(`Done today: ${habit.name}`, `Сделано сегодня: ${habit.name}`)}
			onClick={() => {
				if (done) haptic.tap();
				else haptic.done();
				toggle(habit, day);
			}}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.300 4.300 8.700-9.300" /></svg>
		</button>
	);
};

export const Home = () => {
	const { habits, unsaved } = useStore();
	const now = useToday();
	const done = habits.filter((habit) => habit.days.includes(now)).length;
	useMainButton(tr('Add habit', 'Добавить привычку'), () => navigate('/new', { transition: 'modal' }));
	return (
		<main>
			<header>
				<h1>{format(new Date(), { weekday: 'long' })}</h1>
				<p>{format(new Date(), { day: 'numeric', month: 'long' })}</p>
			</header>
			{unsaved && <p className="notice" role="alert">{tr('The last change was not saved to Telegram cloud. Check your connection.', 'Последнее изменение не сохранилось в облаке Telegram. Проверьте связь.')}</p>}
			{habits.length > 0 ? (
				<>
					<div className="progress">
						<div role="progressbar" aria-label={tr('Done today', 'Сделано сегодня')} aria-valuenow={done} aria-valuemin={0} aria-valuemax={habits.length}>
							<i style={{ transform: `scaleX(${done / habits.length})` }} />
						</div>
						<span>{done === habits.length ? tr('All done for today', 'На сегодня всё') : tr(`${done} of ${habits.length} done`, `Сделано ${done} из ${habits.length}`)}</span>
					</div>
					<ul className="habits">
						{habits.map((habit) => (
							<li key={habit.id} style={tint(habit.color)}>
								<Link to={`/habit/${habit.id}`}>
									<span className="emoji">{habit.emoji}</span>
									<span className="about">
										<strong>{habit.name}</strong>
										<span className="week" aria-hidden="true">
											{Array.from({ length: 7 }, (_, i) => <i key={i} data-on={habit.days.includes(now - 6 + i) || undefined} />)}
											<small>{streak(habit.days, now) > 0 ? countDays(streak(habit.days, now)) : tr('Start today', 'Начните сегодня')}</small>
										</span>
									</span>
								</Link>
								<Check habit={habit} day={now} />
							</li>
						))}
					</ul>
				</>
			) : (
				<section className="empty">
					<h2>{tr('Start with one small habit', 'Начните с одной привычки')}</h2>
					<p>{tr('Tap an idea or add your own.', 'Выберите готовую или добавьте свою.')}</p>
					<ul>
						{IDEAS.map((idea) => (
							<li key={idea.name} style={tint(idea.color)}>
								<button onClick={() => { haptic.tap(); save({ ...idea, id: newId(), days: [] }); }}>
									<span className="emoji">{idea.emoji}</span>{idea.name}
								</button>
							</li>
						))}
					</ul>
				</section>
			)}
		</main>
	);
};

export const Details = () => {
	const { id } = useParams();
	const habit = useStore().habits.find((item) => item.id === id);
	const now = useToday();
	const [offset, setOffset] = useState(0);
	useMainButton(tr('Edit', 'Изменить'), () => navigate(`/habit/${id}/edit`, { transition: 'modal' }), !!habit);
	// Keep the last known habit on screen while the page slides away after a delete
	const [last, setLast] = useState(habit);
	if (habit && habit !== last) setLast(habit);
	const shown = habit ?? last;
	if (!shown) return <Missing />;

	const date = new Date();
	const first = new Date(date.getFullYear(), date.getMonth() + offset, 1);
	const size = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
	const monday = new Date(2024, 0, 1);
	return (
		<main style={tint(shown.color)}>
			<BackLink />
			<header className="hero">
				<span className="emoji">{shown.emoji}</span>
				<h1>{shown.name}</h1>
			</header>
			<dl className="stats">
				<div><dt>{tr('Streak', 'Серия')}</dt><dd>{streak(shown.days, now)}</dd></div>
				<div><dt>{tr('Best', 'Лучшая')}</dt><dd>{bestStreak(shown.days)}</dd></div>
				<div><dt>{tr('Total', 'Всего')}</dt><dd>{shown.days.length}</dd></div>
			</dl>
			<section className="calendar">
				<div className="month">
					<button aria-label={tr('Previous month', 'Предыдущий месяц')} onClick={() => setOffset(offset - 1)}>‹</button>
					<h2>{format(first, { month: 'long', year: 'numeric' })}</h2>
					<button aria-label={tr('Next month', 'Следующий месяц')} disabled={offset === 0} onClick={() => setOffset(offset + 1)}>›</button>
				</div>
				<div className="grid">
					{Array.from({ length: 7 }, (_, i) => (
						<span key={i}>{format(new Date(monday.getTime() + i * 864e5 + 432e5), { weekday: 'short' })}</span>
					))}
					{Array.from({ length: size }, (_, i) => {
						const day = dayOf(first) + i;
						return (
							<button
								key={day}
								style={i === 0 ? { gridColumnStart: ((first.getDay() + 6) % 7) + 1 } : undefined}
								aria-pressed={shown.days.includes(day)}
								aria-current={day === now ? 'date' : undefined}
								disabled={day > now || !habit}
								onClick={() => { haptic.tap(); toggle(shown, day); }}
							>
								{i + 1}
							</button>
						);
					})}
				</div>
				<p>{tr('Tap a day to mark or unmark it.', 'Нажмите на день, чтобы поставить или снять отметку.')}</p>
			</section>
			<button
				className="delete"
				disabled={!habit}
				onClick={async () => {
					if (!(await confirmLoss(tr(`Delete “${shown.name}” and its history?`, `Удалить «${shown.name}» вместе с историей?`), tr('Delete', 'Удалить')))) return;
					remove(shown.id);
					back({ force: true });
				}}
			>
				{tr('Delete habit', 'Удалить привычку')}
			</button>
		</main>
	);
};

export const Edit = () => {
	const { id } = useParams();
	const existing = useStore().habits.find((item) => item.id === id);
	const [initial] = useState(existing ?? { name: '', emoji: EMOJI[0], color: COLORS[0] });
	const [name, setName] = useState(initial.name);
	const [emoji, setEmoji] = useState(initial.emoji);
	const [color, setColor] = useState(initial.color);
	const dirty = name !== initial.name || emoji !== initial.emoji || color !== initial.color;

	const submit = () => {
		if (!name.trim()) return;
		save({ id: existing?.id ?? newId(), days: existing?.days ?? [], name: name.trim(), emoji, color });
		haptic.done();
		back({ force: true });
	};
	useMainButton(tr('Save', 'Сохранить'), submit, !!name.trim());
	useBackHandler(async () => {
		if (await confirmLoss(tr('Discard your changes?', 'Не сохранять изменения?'), tr('Discard', 'Не сохранять'))) back({ force: true });
	}, dirty);
	useEffect(() => {
		guardClosing(dirty);
		return () => guardClosing(false);
	}, [dirty]);

	if (id && !existing) return <Missing />;
	return (
		<main style={tint(color)}>
			<BackLink />
			<header className="hero">
				<span className="emoji">{emoji}</span>
				<h1>{id ? tr('Edit habit', 'Изменить привычку') : tr('New habit', 'Новая привычка')}</h1>
			</header>
			<form onSubmit={(event) => { event.preventDefault(); submit(); }}>
				<label>
					{tr('Name', 'Название')}
					<input value={name} maxLength={40} enterKeyHint="done" autoComplete="off" placeholder={tr('For example, stretch', 'Например, зарядка')} onChange={(event) => setName(event.target.value)} />
				</label>
				<fieldset>
					<legend>{tr('Icon', 'Значок')}</legend>
					<div className="icons">
						{EMOJI.map((item) => <button type="button" key={item} aria-pressed={item === emoji} onClick={() => { haptic.tap(); setEmoji(item); }}>{item}</button>)}
					</div>
				</fieldset>
				<fieldset>
					<legend>{tr('Color', 'Цвет')}</legend>
					<div className="colors">
						{COLORS.map((item, index) => <button type="button" key={item} style={tint(item)} aria-label={tr(`Color ${index + 1}`, `Цвет ${index + 1}`)} aria-pressed={item === color} onClick={() => { haptic.tap(); setColor(item); }} />)}
					</div>
				</fieldset>
			</form>
		</main>
	);
};

export const Missing = () => (
	<main className="message">
		<BackLink />
		<h1>{tr('This habit is gone', 'Этой привычки больше нет')}</h1>
		<p><Link to="/" stack={['/']} transition="fade">{tr('Back to the list', 'К списку')}</Link></p>
	</main>
);

export const Failed = () => {
	useMainButton(tr('Try again', 'Повторить'), load);
	return (
		<main className="message">
			<h1>{tr('Could not load your habits', 'Не удалось загрузить привычки')}</h1>
			<p>{tr('Telegram cloud did not answer. Check your connection.', 'Облако Telegram не ответило. Проверьте связь.')}</p>
		</main>
	);
};
