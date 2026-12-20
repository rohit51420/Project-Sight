import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';

export const api = axios.create({ baseURL: '/api', timeout: 25000 });

let csrfPending = null;

export const ensureCsrf = async () => {
  if (!csrfPending) {
    csrfPending = api
      .get('/auth/csrf')
      .then(response => {
        const token = response.data?.data;
        if (typeof token !== 'string' || !token) {
          throw new Error('Unable to initialize request security.');
        }
        return token;
      })
      .finally(() => {
        csrfPending = null;
      });
  }
  return csrfPending;
};

api.interceptors.request.use(async config => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method)) {
    config.headers['X-CSRF-Token'] = await ensureCsrf();
  }
  return config;
});

export const issue = error => {
  if (axios.isCancel?.(error) || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
    return '';
  }
  const body = error?.response?.data;
  return body?.errors?.length
    ? body.errors.map(item => (item.field ? item.field + ': ' : '') + item.message).join(' · ')
    : body?.message ??
        (error?.code === 'ECONNABORTED'
          ? 'The request timed out. Try again.'
          : 'Could not reach the server. Check your connection and try again.');
};

export const request = async (method, url, data, config = {}) =>
  (await api({ method, url, data, ...config })).data.data;

export const requestWithMeta = async (method, url, data, config = {}) => {
  const res = await api({ method, url, data, ...config });
  return { data: res.data.data, meta: res.data.meta ?? null };
};

export const uploadWithProgress = async (url, formData, onProgress) => {
  const res = await api.post(url, formData, {
    timeout: 60000,
    onUploadProgress: event => {
      if (event.total && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
      }
    }
  });
  return res.data.data;
};

const Context = createContext(null);
export const useSession = () => useContext(Context);

export function Session({ children }) {
  const [user, setUser] = useState(undefined);
  const [startup, setStartup] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);

  const initialize = useCallback(async () => {
    setStartup('');
    setUser(undefined);
    try {
      await ensureCsrf();
      const me = await request('get', '/auth/me');
      setSessionExpired(false);
      setUser(me);
    } catch (error) {
      if (error.response?.status === 401) {
        setUser(null);
        return;
      }
      setStartup(issue(error));
      setUser(null);
    }
  }, []);

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    const id = api.interceptors.response.use(undefined, error => {
      if (error.response?.status === 401 && !error.config?.url?.startsWith('/auth/')) {
        setSessionExpired(true);
        setUser(null);
      }
      return Promise.reject(error);
    });
    return () => api.interceptors.response.eject(id);
  }, []);

  return (
    <Context.Provider value={{ user, setUser, startup, initialize, sessionExpired, setSessionExpired }}>
      {children}
    </Context.Provider>
  );
}

export function useResource(path, options = {}) {
  const withMeta = Boolean(options.withMeta);
  const [state, setState] = useState({ path, data: null, meta: null, error: '', loading: Boolean(path) });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(n => n + 1), []);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let live = true;
    setState(prev =>
      prev.path === path ? { ...prev, loading: true, error: '' } : { path, data: null, meta: null, error: '', loading: true }
    );

    const exec = withMeta
      ? requestWithMeta('get', path, undefined, { signal: controller.signal })
      : request('get', path, undefined, { signal: controller.signal }).then(data => ({ data, meta: null }));

    exec.then(
      ({ data, meta }) => {
        if (live) setState({ path, data, meta, error: '', loading: false });
      },
      error => {
        if (!live || axios.isCancel?.(error) || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
          return;
        }
        setState({ path, data: null, meta: null, error: issue(error), loading: false });
      }
    );

    return () => {
      live = false;
      controller.abort();
    };
  }, [path, version, withMeta]);

  return {
    ...(state.path === path ? state : { data: null, meta: null, error: '', loading: Boolean(path) }),
    reload
  };
}
