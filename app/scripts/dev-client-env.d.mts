type Env=Readonly<Record<string,string|undefined>>;
export declare function devClientEnv(eas:{readonly build:{readonly development:{readonly env:Readonly<Record<string,string>>}}},env:Env):Env;
