const requireEnv = (name: string): string => {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
};

export const twitterConfig: { readonly [key: string]: string } = {
    consumer_key: requireEnv('TWITTER_CONSUMER_KEY'),
    consumer_secret: requireEnv('TWITTER_CONSUMER_SECRET'),
    request_token_uri: 'https://api.twitter.com/oauth/request_token',
    login_authorise_uri: 'https://api.twitter.com/oauth/authorize',
    login_dialog_uri: 'https://api.twitter.com/oauth/authenticate',
    access_token_uri: 'https://api.twitter.com/oauth/access_token',
    verify_user_login: 'https://api.twitter.com/1.1/account/verify_credentials.json',
    oauth_redirect_uri: process.env.TWITTER_OAUTH_REDIRECT_URI || 'http://localhost:5174/'
};

export const googleConfig: { readonly [key: string]: string } = {

}
