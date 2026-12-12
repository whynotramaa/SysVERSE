import 'server-only';

export interface OAuthProfile {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}
export interface Provider {
  authorize: string;
  token: string;
  scope: string;
  clientId?: string;
  clientSecret?: string;
  profile: (accessToken: string) => Promise<OAuthProfile>;
}

const ua = { 'user-agent': 'syssim-oauth', accept: 'application/json' };

export const PROVIDERS: Record<string, Provider> = {
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    async profile(at) {
      const h = { ...ua, authorization: `Bearer ${at}` };
      const u = (await (await fetch('https://api.github.com/user', { headers: h })).json()) as { id: number; name: string | null; login: string; avatar_url: string };
      const emails = (await (await fetch('https://api.github.com/user/emails', { headers: h })).json()) as { email: string; primary: boolean; verified: boolean }[];
      const e = emails.find((x) => x.primary && x.verified) ?? emails.find((x) => x.verified);
      if (!e) throw new Error('GitHub account has no verified email');
      return { id: String(u.id), email: e.email, name: u.name ?? u.login, avatarUrl: u.avatar_url };
    },
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    async profile(at) {
      const u = (await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { ...ua, authorization: `Bearer ${at}` } })).json()) as { sub: string; email: string; email_verified: boolean; name: string; picture: string };
      if (!u.email_verified) throw new Error('Google email is not verified');
      return { id: u.sub, email: u.email, name: u.name, avatarUrl: u.picture };
    },
  },
};
export const enabledProviders = () => Object.entries(PROVIDERS).filter(([, p]) => p.clientId && p.clientSecret).map(([k]) => k);
