import { createRoot } from 'react-dom/client';
import { Route, Router } from 'glidestack';
import { connectTelegram } from 'glidestack/telegram';
import { load, useStore } from './habits';
import { Details, Edit, Failed, Home, Missing } from './pages';
import { app, inTelegram, lang, tr, useCurrentAction } from './telegram';
import './style.css';

/** Stands in for Telegram's main button in a plain browser */
const BrowserButton = () => {
	const action = useCurrentAction();
	return action ? <footer><button disabled={!action.enabled} onClick={action.run}>{action.text}</button></footer> : null;
};

const App = () => {
	const { status } = useStore();
	return (
		<>
			<div className="screen">
				{status === 'loading' && <p className="loading" role="status">{tr('Loading…', 'Загрузка…')}</p>}
				{status === 'failed' && <Failed />}
				{status === 'ready' && (
					<Router initialStack={(href) => (href === '/' ? ['/'] : ['/', href])}>
						<Route path="/" element={<Home />} />
						<Route path="/new" element={<Edit />} transition="modal" />
						<Route path="/habit/$id" element={<Details />} />
						<Route path="/habit/$id/edit" element={<Edit />} transition="modal" />
						<Route path="*" element={<Missing />} />
					</Router>
				)}
			</div>
			{!inTelegram && <BrowserButton />}
		</>
	);
};

document.documentElement.lang = lang;
document.title = tr('Habits', 'Привычки');
if (inTelegram) {
	connectTelegram();
	if (app!.isVersionAtLeast('6.1')) {
		app!.setHeaderColor('secondary_bg_color');
		app!.setBackgroundColor('secondary_bg_color');
	}
	if (app!.isVersionAtLeast('7.10')) app!.setBottomBarColor('secondary_bg_color');
	app!.expand();
}
createRoot(document.getElementById('root')!).render(<App />);
load().then(() => app?.ready());
