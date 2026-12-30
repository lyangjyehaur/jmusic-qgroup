import { AppSettingsPage, PWAProvider } from './pwa';
import { OperationToasts } from './operation-toast';
import { AppearanceProvider,bootstrapAppearance } from './appearance-preferences';
import { bootstrapPageStyleOrder } from './page-style-order';
import { bootstrapBrowserInsets } from './browser-insets';
import React, { startTransition } from 'react';
import { lazyPage } from './lazy-page';
import { bootstrapRoutePrefetch } from './route-prefetch';
import type { Root } from 'react-dom/client';
import { createBrowserRouter, Link, Navigate, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {GroupEntry} from './group-entry';
import {GroupsPage} from './groups-page';
import { EmptyState } from 'yahha-ui';
import { LegacyLocalGuard } from './legacy-local-guard';
// Activity styles are already in the initial entry. Workspace editor styles
// remain deferred until a route that actually uses them is opened.
const BetaMusic = lazyPage(() => import('./beta-interest-music'), {workspaceStyles:false});
const BetaAnime = lazyPage(() => import('./beta-interest-anime'), {workspaceStyles:false});
const BetaPeople = lazyPage(() => import('./beta-people'), {workspaceStyles:false});
const BetaMusicEntry = lazyPage(() => import('./beta-music-entry'), {workspaceStyles:false});
const BetaAnimeEntry = lazyPage(() => import('./beta-anime-entry'), {workspaceStyles:false});
const BetaPerson = lazyPage(() => import('./beta-person'), {workspaceStyles:false});
const BetaParticipationRecords = lazyPage(() => import('./beta-participation-records'), {workspaceStyles:false});
const BetaClaims = lazyPage(() => import('./activity-claims').then(m=>({default:m.BetaClaims})), {workspaceStyles:false});
const BetaInvitations = lazyPage(() => import('./activity-invitations').then(m=>({default:m.BetaInvitations})), {workspaceStyles:false});
const BetaInbox = lazyPage(() => import('./beta-inbox'), {workspaceStyles:false});
const BetaDevices = lazyPage(() => import('./beta-devices'), {workspaceStyles:false});
const BetaPaymentCodes = lazyPage(() => import('./beta-payment-codes'), {workspaceStyles:false});
const BetaPersonalSongs = lazyPage(() => import('./beta-personal-songs'), {workspaceStyles:false});
const BetaLive = lazyPage(() => import('./beta-live'), {workspaceStyles:false});
const BetaAdminLive = lazyPage(() => import('./beta-admin-live'), {workspaceStyles:false});
const BetaActivities = lazyPage(() => import('./beta-activities'), {workspaceStyles:false});
const BetaDrafts = lazyPage(() => import('./beta-drafts'), {workspaceStyles:false});
const BetaEditActivity = lazyPage(() => import('./beta-edit-activity'), {workspaceStyles:false});
const BetaLogin = lazyPage(() => import('./beta-auth').then(module => ({ default: module.BetaLogin })), {workspaceStyles:false});
const BetaAuthConfirm = lazyPage(() => import('./beta-auth').then(module => ({ default: module.BetaAuthConfirm })), {workspaceStyles:false});
const BetaRegister = lazyPage(() => import('./beta-auth').then(module => ({ default: module.BetaRegister })), {workspaceStyles:false});
const BetaWelcome = lazyPage(() => import('./beta-onboarding'), {workspaceStyles:false});
const BetaPersonal = lazyPage(() => import('./beta-personal'), {workspaceStyles:false});
const BetaAccountProfile = lazyPage(() => import('./beta-account-profile'), {workspaceStyles:false});
const BetaAppearance = lazyPage(() => import('./beta-appearance'), {workspaceStyles:false});
const BetaMyMusic = lazyPage(() => import('./beta-my-music'), {workspaceStyles:false});
const BetaMusicEntries = lazyPage(() => import('./beta-music-entries'), {workspaceStyles:false});
const BetaMyAnime = lazyPage(() => import('./beta-my-anime'), {workspaceStyles:false});
const Activities = lazyPage(() => import('./kimi-activities').then(module => ({default:module.KimiActivitiesPage})),{workspaceStyles:false});
import { LegacyEntryLayout } from './activity-entry';
const MusicWorkspace = lazyPage(() => import('./music-selection').then(module => ({ default: module.MusicWorkspace })));
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } });
const AdminBotPage = lazyPage(() => import('./admin-bot').then(module => ({ default: module.AdminBotPage })));
const AdminBotDeliveriesPage = lazyPage(() => import('./bot-deliveries').then(module => ({ default: module.AdminBotDeliveriesPage })));
const BotDeliveriesPage = lazyPage(() => import('./bot-deliveries').then(module => ({ default: module.BotDeliveriesPage })));
const MusicRoomsPage = lazyPage(() => import('./music-rooms').then(module => ({ default: module.MusicRoomsPage })));
const AdminAppearancePage = lazyPage(() => import('./admin-appearance').then(module => ({ default: module.AdminAppearancePage })));
const AdminBackupsPage = lazyPage(() => import('./admin-backups').then(module => ({ default: module.AdminBackupsPage })));
const AppearancePage = lazyPage(() => import('./appearance-page').then(module => ({ default: module.AppearancePage })));
const AdminMusicErasurePage = lazyPage(() => import('./admin-music-erasure').then(module => ({ default: module.AdminMusicErasurePage })));
const InboxPage = lazyPage(() => import('./inbox').then(module => ({ default: module.InboxPage })));
const AccountPrivacy = lazyPage(() => import('./account-privacy').then(module => ({default:module.AccountPrivacy})));
const GroupAdministrationRecovery = lazyPage(() => import('./group-administration-recovery').then(module => ({default:module.GroupAdministrationRecovery})));
const GroupLegacyRecovery = lazyPage(() => import('./group-legacy-recovery').then(module => ({default:module.GroupLegacyRecovery})));
const LegacyLocalPage = lazyPage(() => import('./legacy-local').then(module => ({ default: module.LegacyLocalPage })));
const ActivityWorkspace = lazyPage(() => import('./activity-workspace').then(module => ({ default: module.ActivityWorkspace })));
const ActivityDraftPage = lazyPage(() => import('./activity-drafts').then(module => ({ default: module.ActivityDraftPage })));
const ActivityDraftsPage = lazyPage(() => import('./activity-drafts').then(module => ({ default: module.ActivityDraftsPage })));
const ActivityArrangementPage = lazyPage(() => import('./activity-drafts').then(module => ({ default: module.ActivityArrangementPage })));
const ActivityConditionsPage = lazyPage(() => import('./activity-conditions').then(module => ({ default: module.ActivityConditionsPage })));
const ActivityLifecyclePage = lazyPage(() => import('./activity-lifecycle').then(module => ({ default: module.ActivityLifecyclePage })));
const ActivityRegistrationPage = lazyPage(() => import('./activity-registration').then(module => ({ default: module.ActivityRegistrationPage })));
const ActivityInvitationsPage = lazyPage(() => import('./activity-invitations').then(module => ({ default: module.ActivityInvitationsPage })));
const AcceptActivityInvitationPage = lazyPage(() => import('./activity-invitations').then(module => ({ default: module.AcceptActivityInvitationPage })));
const ActivityClaimsPage = lazyPage(() => import('./activity-claims').then(module => ({ default: module.ActivityClaimsPage })));
const RequestAttendeeClaimPage = lazyPage(() => import('./activity-claims').then(module => ({ default: module.RequestAttendeeClaimPage })));
const ActivityFinancePage = lazyPage(() => import('./activity-finance').then(module => ({ default: module.ActivityFinancePage })));
const ActivitySettlementPage = lazyPage(() => import('./activity-settlement').then(module => ({ default: module.ActivitySettlementPage })));
const ActivitySettlementEditor = lazyPage(() => import('./activity-settlement').then(module => ({ default: module.ActivitySettlementEditor })));
const RoomPlanHistoryPage = lazyPage(() => import('./activity-room-overview').then(module => ({ default: module.RoomPlanHistoryPage })));
const MyMusicEntriesPage = lazyPage(() => import('./music-entries').then(module => ({ default: module.MyMusicEntriesPage })));
const MusicEntryEditorPage = lazyPage(() => import('./music-entries').then(module => ({ default: module.MusicEntryEditorPage })));
const ActivityRoomsPage = lazyPage(() => import('./activity-rooms').then(module => ({ default: module.ActivityRoomsPage })));
const ActivityHistoryPage = lazyPage(() => import('./activity-history').then(module => ({ default: module.ActivityHistoryPage })));
const ActivityAttendancePage = lazyPage(() => import('./activity-attendance').then(module => ({ default: module.ActivityAttendancePage })));
const ParticipationPage = lazyPage(() => import('./participation').then(module => ({ default: module.ParticipationPage })));
const ActivityDelegationPage = lazyPage(() => import('./activity-delegation').then(module => ({ default: module.ActivityDelegationPage })));
const AcceptActivityDelegationPage = lazyPage(() => import('./activity-delegation').then(module => ({ default: module.AcceptActivityDelegationPage })));
const TimePollPage = lazyPage(() => import('./time-polls').then(module => ({ default: module.TimePollPage })));
const TimePollsPage = lazyPage(() => import('./time-polls').then(module => ({ default: module.TimePollsPage })));
const NewTimePollPage = lazyPage(() => import('./time-polls').then(module => ({ default: module.NewTimePollPage })));
const ActivityAccessPage = lazyPage(() => import('./activity-access').then(module => ({ default: module.ActivityAccessPage })));
const ActivitySharePage = lazyPage(() => import('./activity-access').then(module => ({ default: module.ActivitySharePage })));
const BetaActivityShare = lazyPage(() => import('./beta-activity-share'));
const ContactPage = lazyPage(() => import('./contact').then(module => ({ default: module.ContactPage })));
const Music = lazyPage(() => import('./music').then(module => ({ default: module.Music })));
const MusicEntryPage = lazyPage(() => import('./music-entry').then(module => ({ default: module.MusicEntryPage })));
const BetaMusicFields=lazyPage(()=>import('./beta-music-tools').then(module=>({default:module.BetaMusicFields})));
const BetaMusicContact=lazyPage(()=>import('./beta-music-tools').then(module=>({default:module.BetaMusicContact})));
const BetaMusicShare=lazyPage(()=>import('./beta-music-tools').then(module=>({default:module.BetaMusicShare})));
const MusicSharePage = lazyPage(() => import('./music-share').then(module => ({ default: module.MusicSharePage })));
const MusicTrendPage = lazyPage(() => import('./music-trend').then(module => ({ default: module.MusicTrendPage })));
const MusicShoutsPage = lazyPage(() => import('./music-shouts').then(module => ({ default: module.MusicShoutsPage })));
const MusicShoutPage = lazyPage(() => import('./music-shouts').then(module => ({ default: module.MusicShoutPage })));
const AdminShoutsPage = lazyPage(() => import('./admin-shouts').then(module => ({ default: module.AdminShoutsPage })));
const AdminMusicCatalogPage = lazyPage(() => import('./admin-music-catalog').then(module => ({ default: module.AdminMusicCatalogPage })));
const MusicCirclesPage = lazyPage(() => import('./music-circles').then(module => ({ default: module.MusicCirclesPage })));
const MyMusic = lazyPage(() => import('./account').then(module => ({ default: module.MyMusic })));
const MyPage = lazyPage(() => import('./account').then(module => ({ default: module.MyPage })));
const Accounts = lazyPage(() => import('./auth').then(module => ({ default: module.Accounts })));
const AuthConfirm = lazyPage(() => import('./auth').then(module => ({ default: module.AuthConfirm })));
const Login = lazyPage(() => import('./auth').then(module => ({ default: module.Login })));
const Devices = lazyPage(() => import('./devices').then(module => ({ default: module.Devices })));
const AcceptDevice = lazyPage(() => import('./devices').then(module => ({ default: module.AcceptDevice })));
const Privacy = lazyPage(() => import('./privacy').then(module => ({ default: module.Privacy })));
const Registration = lazyPage(() => import('./registration').then(module => ({ default: module.Registration })));
const RegistrationAdmin = lazyPage(() => import('./registration').then(module => ({ default: module.RegistrationAdmin })));
const AdminMusicAccess = lazyPage(() => import('./admin-music-access').then(module => ({ default: module.AdminMusicAccess })));
const PersonalSongsPage = lazyPage(() => import('./personal-songs').then(module => ({ default: module.PersonalSongsPage })));
const AccountProfilePage = lazyPage(() => import('./account-profile').then(module => ({ default: module.AccountProfilePage })));
const PaymentCodesPage = lazyPage(() => import('./payment-codes').then(module => ({ default: module.PaymentCodesPage })));
const SettlementImagesPage = lazyPage(() => import('./settlement-images').then(module => ({ default: module.SettlementImagesPage })));
const AdminHome = lazyPage(() => import('./admin').then(module => ({ default: module.AdminHome })));
const AdminPrivacy = lazyPage(() => import('./admin-privacy').then(module => ({ default: module.AdminPrivacy })));
const AdminPrivacyReview = lazyPage(() => import('./admin-privacy').then(module => ({ default: module.AdminPrivacyReview })));
const AdminAccessPage = lazyPage(() => import('./admin-users').then(module => ({ default: module.AdminAccessPage })));
const AdminDirectory = lazyPage(() => import('./admin-users').then(module => ({ default: module.AdminDirectory })));
const AdminBlockedVisitsPage = lazyPage(() => import('./admin-blocked-visits').then(module => ({ default: module.AdminBlockedVisitsPage })));
const AdminUserPage = lazyPage(() => import('./admin-users').then(module => ({ default: module.AdminUserPage })));
const MyPrivacy = lazyPage(() => import('./my-privacy').then(module => ({ default: module.MyPrivacy })));
const PrivacyConsentPage = lazyPage(() => import('./privacy-consent').then(module => ({ default: module.PrivacyConsentPage })));
const MusicContactPage = lazyPage(() => import('./music-contact').then(module => ({ default: module.MusicContactPage })));
const MusicComparisonPage = lazyPage(() => import('./music-matches').then(module => ({ default: module.MusicComparisonPage })));
const People = lazyPage(() => import('./people').then(module => ({ default: module.People })));
const SearchPage = lazyPage(() => import('./search').then(module => ({ default: module.SearchPage })));
const PersonMusic = lazyPage(() => import('./people').then(module => ({ default: module.PersonMusic })));
const MusicRecovery = lazyPage(() => import('./music-recovery').then(module => ({ default: module.MusicRecovery })));
const MusicFieldsPage = lazyPage(() => import('./music-fields').then(module => ({ default: module.MusicFieldsPage })));
const AdminMusicDirectory = lazyPage(() => import('./admin-music').then(module => ({ default: module.AdminMusicDirectory })));
const AdminMusicPage = lazyPage(() => import('./admin-music').then(module => ({ default: module.AdminMusicPage })));
const GuidePage = lazyPage(() => import('./guide').then(module => ({ default: module.GuidePage })));
function Missing() { return <EmptyState title="這個入口不存在" action={<Link to="/activities">回到活動</Link>} />; }
const WelcomePage = lazyPage(() => import('./onboarding').then(module => ({ default: module.WelcomePage })));
const AnimePage = lazyPage(() => import('./anime').then(module => ({ default: module.AnimePage })));
function createAppRouter() { const pages = [
  { path: 'time-polls', element: <TimePollsPage /> }, { path: 'time-polls/new', element: <LegacyLocalGuard><NewTimePollPage /></LegacyLocalGuard> }, { path: 'time-polls/:id', element: <TimePollPage /> }, { path: 'time-polls/:id/manage', element: <TimePollPage manage /> },
  { path: 'admin/bot', element: <AdminBotPage /> },
  { path: 'admin/bot/deliveries', element: <AdminBotDeliveriesPage /> },

  { path: 'time-polls/:id/bot-deliveries', element: <BotDeliveriesPage entity="poll" /> },
  { path: 'admin/appearance', element: <AdminAppearancePage /> },
  { path: 'admin/backups', element: <AdminBackupsPage /> },
  { path: 'me/app', element: <AppSettingsPage /> },
  { path: 'me/appearance', element: <AppearancePage /> },
  { path: 'inbox', element: <InboxPage /> },
  { path: 'me/operation-results/:key', element: <GroupAdministrationRecovery /> },
  { path: 'me/legacy-operation-results', element: <GroupLegacyRecovery /> },
  { path: 'me/legacy-operation-results/:key', element: <GroupLegacyRecovery /> },
  { path: 'me/local-history', element: <LegacyLocalPage /> },
  { path: 'beta', element: <Navigate replace to="/beta/activities" /> },
  { path: 'beta/login', element: <BetaLogin /> },
  { path: 'beta/auth/confirm', element: <BetaAuthConfirm /> },
  { path: 'beta/register', element: <BetaRegister /> },
  { path: 'beta/welcome', element: <BetaWelcome /> },
  { path: 'beta/interests/music/:id', element: <BetaMusicEntry /> },
  { path: 'beta/interests/music', element: <BetaMusic /> },
  { path: 'beta/interests/anime/:id', element: <BetaAnimeEntry /> },
  { path: 'beta/interests/anime', element: <BetaAnime /> },
  { path: 'beta/people/:id', element: <BetaPerson /> },
  { path: 'beta/people', element: <BetaPeople /> },
  { path: 'beta/inbox', element: <BetaInbox /> },
  { path: 'beta/me/devices', element: <BetaDevices /> },
  { path: 'beta/me/payment-codes', element: <BetaPaymentCodes /> },
  { path: 'beta/me/participation', element: <BetaParticipationRecords /> },
  { path: 'beta/activities/:id/claims', element: <BetaActivities overlay={<BetaClaims />} /> },
  { path: 'beta/activities/:id/claims/:token', element: <BetaClaims /> },
  { path: 'beta/activities/:id/invitations', element: <BetaActivities overlay={<BetaInvitations />} /> },
  { path: 'beta/activities/:id/invitations/:token', element: <BetaInvitations /> },
  { path: 'beta/me/songs', element: <BetaPersonalSongs /> },
  { path: 'beta/me', element: <BetaPersonal /> },
  { path: 'beta/me/music/details', element:<BetaMusicFields/> },
  { path: 'beta/me/music/contact', element:<BetaMusicContact/> },
  { path: 'beta/me/music/share', element:<BetaMusicShare/> },
  { path: 'beta/me/music', element: <BetaMyMusic /> },
  { path: 'beta/me/music/entries', element: <BetaMusicEntries /> },
  { path: 'beta/me/music/entries/new', element: <BetaMusicEntries command="create" /> },
  { path: 'beta/me/music/entries/:id/edit', element: <BetaMusicEntries command="update" /> },
  { path: 'beta/me/music/entries/:id/delete', element: <BetaMusicEntries command="delete" /> },
  { path: 'beta/me/anime', element: <BetaMyAnime /> },
  { path: 'beta/me/profile', element: <BetaAccountProfile /> },
  { path: 'beta/me/appearance', element: <BetaAppearance /> },
  { path: 'beta/activities', element: <BetaActivities /> },
  { path: 'beta/activities/new', element: <BetaActivities create /> },
  { path: 'beta/activities/drafts', element: <BetaDrafts /> },
  { path: 'beta/activities/drafts/:id/edit', element: <BetaDrafts /> },
  { path: 'beta/activities/:id/edit', element: <BetaEditActivity /> },
  { path: 'beta/activities/:id/share', element: <BetaActivityShare /> },
  { path: 'beta/activities/:id', element: <BetaActivities /> },
  { index: true, element: <Activities /> }, { path: 'activities', element: <Activities /> }, { path: 'activities/:id', element: <ActivityWorkspace />, children: [
    { index: true },
    { path: 'share', element: <ActivitySharePage/> },
    { path: 'arrangements', element: <LegacyLocalGuard><ActivityArrangementPage /></LegacyLocalGuard> },
    { path: 'conditions', element: <ActivityConditionsPage /> },
    { path: 'settlement', element: <ActivitySettlementPage /> },
    { path: 'settlement/edit', element: <LegacyLocalGuard><ActivitySettlementEditor /></LegacyLocalGuard> },
    { path: 'rooms', element: <LegacyLocalGuard><ActivityRoomsPage /></LegacyLocalGuard> },
    { path: 'rooms/history', element: <RoomPlanHistoryPage /> },
    { path: 'finance', element: <LegacyLocalGuard><ActivityFinancePage /></LegacyLocalGuard> },
    { path: 'settlement/images', element: <SettlementImagesPage /> },
    { path: 'history', element: <ActivityHistoryPage /> },
    { path: 'attendance', element: <ActivityAttendancePage /> },
    { path: 'delegation', element: <ActivityDelegationPage /> },
    { path: 'claims', element: <ActivityClaimsPage /> },
    { path: 'invitations', element: <ActivityInvitationsPage /> },
    { path: 'lifecycle', element: <ActivityLifecyclePage /> },
    { path: 'signup', element: <ActivityRegistrationPage /> },
    { path: 'registration', element: <ActivityRegistrationPage manage /> },
    { path: 'bot-deliveries', element: <BotDeliveriesPage entity="activity" /> },
  ] },
  { path: 'me/anime', element: <AnimePage/> }, { path: 'people/anime', element: <AnimePage/> },
  { path: 'anime', element: <AnimePage/> }, { path: 'anime/new', element: <AnimePage/> }, { path: 'anime/matches', element: <AnimePage/> }, { path: 'anime/:id', element: <AnimePage/> },
  { path: 'contact', element: <ContactPage/> }, { path: 'guide', element: <GuidePage/> }, { path: 'me/activities', element: <Activities mine/> },
  { path: 'activities/:id/access/:token', element: <ActivityAccessPage/> },
  { path: 'activities/new', element: <LegacyLocalGuard><ActivityDraftPage /></LegacyLocalGuard> }, { path: 'activities/:id/edit', element: <LegacyLocalGuard><ActivityDraftPage /></LegacyLocalGuard> }, { path: 'me/activities/drafts', element: <ActivityDraftsPage /> },
  { path: 'activities/participation', element: <ParticipationPage /> }, { path: 'me/participation', element: <ParticipationPage mine /> },

  { path: 'activities/:id/delegation/:token', element: <AcceptActivityDelegationPage /> },
  { path: 'activities/:id/claims/:token', element: <RequestAttendeeClaimPage /> },
  { path: 'activities/:id/invitations/:token', element: <AcceptActivityInvitationPage /> },

  { element: <MusicWorkspace />, children: [
    { path: 'search', element: <SearchPage /> }, { path: 'music', element: <Music /> }, { path: 'music/trends', element: <MusicTrendPage /> }, { path: 'music/entries/:id', element: <MusicEntryPage /> }, { path: 'me/music', element: <MyMusic /> }, { path: 'me/music/share', element: <MusicSharePage /> },
    { path: 'people', element: <People /> }, { path: 'people/:id', element: <PersonMusic /> }, { path: 'people/:id/compare', element: <MusicComparisonPage /> },
  ] }, { path: 'me', element: <MyPage /> },
  { path: 'me/music/entries', element: <MyMusicEntriesPage /> }, { path: 'me/music/entries/new', element: <MusicEntryEditorPage command="create" /> },
  { path: 'me/music/entries/:id/edit', element: <MusicEntryEditorPage command="update" /> }, { path: 'me/music/entries/:id/delete', element: <MusicEntryEditorPage command="delete" /> }, { path: '*', element: <Missing /> },
  { path: 'me/music/contact', element: <MusicContactPage /> },
  { path: 'people/shouts', element: <MusicShoutsPage /> }, { path: 'people/shouts/history', element: <MusicShoutsPage history /> }, { path: 'people/shouts/:id', element: <MusicShoutPage /> }, { path: 'people/circles', element: <MusicCirclesPage /> },
  { path: 'admin/shouts', element: <AdminShoutsPage /> }, { path: 'admin/music-entries', element: <AdminMusicCatalogPage /> },
  { path: 'tools/room-lab', element: <MusicRoomsPage /> },
  { path: 'me/music/recover', element: <MusicRecovery /> },
  { path: 'me/music/details', element: <MusicFieldsPage /> },
  { path: 'admin/music', element: <AdminMusicDirectory /> }, { path: 'admin/music/:id/erase', element: <AdminMusicErasurePage /> }, { path: 'admin/music-reset', element: <AdminMusicErasurePage reset /> }, { path: 'admin/music/:id', element: <AdminMusicPage /> },
  { path: 'welcome', element: <WelcomePage/> },
  { path: 'login', element: <Login /> }, { path: 'auth/confirm', element: <AuthConfirm /> }, { path: 'me/accounts', element: <Accounts /> }, { path: 'privacy', element: <Privacy /> }, { path: 'me/devices', element: <Devices /> }, { path: 'me/devices/accept', element: <AcceptDevice /> },
  { path: 'register', element: <Registration /> }, { path: 'admin/registration', element: <RegistrationAdmin /> },
  { path: 'admin/music-access', element: <AdminMusicAccess /> },
  { path: 'me/songs', element: <PersonalSongsPage /> },
  { path: 'me/profile', element: <AccountProfilePage /> },
  { path: 'me/payment-codes', element: <PaymentCodesPage /> },
  { path: 'me/privacy', element: <MyPrivacy /> },
  {path:'account/privacy',element:<AccountPrivacy/>},
  { path: 'me/privacy/consent', element: <PrivacyConsentPage /> },
  { path: 'admin', element: <AdminHome /> }, { path: 'admin/privacy', element: <AdminPrivacy /> }, { path: 'admin/privacy/:id', element: <AdminPrivacyReview /> }, { path: 'admin/blocked-visits', element: <AdminBlockedVisitsPage /> }, { path: 'admin/access', element: <AdminAccessPage /> }, { path: 'admin/users', element: <AdminDirectory /> }, { path: 'admin/users/:id', element: <AdminUserPage /> },
];return createBrowserRouter([
 {path:'groups',element:<GroupsPage/>},
 {path:'g/:groupId',element:<GroupEntry/>,errorElement:<main className="main"><EmptyState title="暫時無法顯示頁面" description="請重新整理；已保存的草稿會保留。" action={<a href="/groups">選擇群空間</a>}/></main>,children:pages},
 {element:<LegacyEntryLayout/>,errorElement:<main className="main"><EmptyState title="暫時無法顯示頁面" description="請重新整理；已保存的草稿會保留。" action={<a href="/activities">回到活動</a>}/></main>,children:[...pages,
  { path: 'beta/live', element: <BetaLive /> },
  { path: 'beta/admin/live-rooms', element: <BetaAdminLive /> }
 ]},
 ]); }
export function mountApp(root:Root) {
const router = createAppRouter();
bootstrapPageStyleOrder();
bootstrapRoutePrefetch(router.routes);
bootstrapBrowserInsets();
bootstrapAppearance();
startTransition(() => root.render(<React.StrictMode><QueryClientProvider client={client}><AppearanceProvider><OperationToasts/><PWAProvider><RouterProvider router={router} /></PWAProvider></AppearanceProvider></QueryClientProvider></React.StrictMode>));
}
