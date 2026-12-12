import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { X, Bookmark, FileText, Play } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { storeAuthUser, type GoogleUser } from '../GoogleOneTap/GoogleOneTap';
import { trackUserRegistration } from '../../utils/cdpTracking';
import './SignInToSaveModal.css';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export type SaveItemType = 'vehicle' | 'article' | 'video';

interface SignInToSaveModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemType: SaveItemType;
  itemName?: string;
  itemImage?: string;
}

const getItemTypeLabel = (type: SaveItemType): string => {
  switch (type) {
    case 'vehicle': return 'vehicle';
    case 'article': return 'article';
    case 'video': return 'video';
    default: return 'item';
  }
};

const getItemTypeIcon = (type: SaveItemType) => {
  switch (type) {
    case 'vehicle': return <Bookmark size={20} />;
    case 'article': return <FileText size={20} />;
    case 'video': return <Play size={20} />;
    default: return <Bookmark size={20} />;
  }
};

/**
 * Decode JWT token from Google
 */
const decodeJWT = (token: string): GoogleUser | null => {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(jsonPayload);
    
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      given_name: payload.given_name,
      family_name: payload.family_name,
      picture: payload.picture,
      email_verified: payload.email_verified,
      locale: payload.locale,
    };
  } catch (error) {
    console.error('Failed to decode JWT:', error);
    return null;
  }
};

const SignInToSaveModal = ({ 
  isOpen,
  onClose,
  itemType,
  itemName,
  itemImage,
}: SignInToSaveModalProps) => {
  const navigate = useNavigate();
  const { socialSignIn } = useAuth();
  const [isClosing, setIsClosing] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isGoogleReady, setIsGoogleReady] = useState(false);
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const scriptLoadedRef = useRef(false);

  // Handle successful Google sign-in
  const handleGoogleCredentialResponse = useCallback((response: { credential: string }) => {
    console.log('[SignInToSaveModal] Google credential response received');
    
    const user = decodeJWT(response.credential);
    
    if (user) {
      console.log('[SignInToSaveModal] User decoded:', user.email);
      
      // Store user in localStorage
      storeAuthUser(user);
      
      // Notify AuthContext so Header can show user and avatar
      // Skip onboarding since user is saving a vehicle on a high-intent page
      window.dispatchEvent(new CustomEvent('auth-google-signin', { 
        detail: { ...user, skipOnboarding: true, source: 'save_modal' } 
      }));

      // Track registration with CDP
      trackUserRegistration('google_one_tap', {
        email: user.email,
        name: user.name,
        user_id: user.id,
      });
      
      // Close modal after successful sign-in
      setIsClosing(true);
      setTimeout(() => {
        setIsClosing(false);
        onClose();
      }, 200);
    } else {
      console.error('[SignInToSaveModal] Failed to decode user information');
      setIsSigningIn(false);
    }
  }, [onClose]);

  // Load Google Identity Services script
  useEffect(() => {
    if (!isOpen || scriptLoadedRef.current) return;

    // Check if script is already loaded
    if (window.google?.accounts?.id) {
      console.log('[SignInToSaveModal] Google script already loaded');
      setIsGoogleReady(true);
      scriptLoadedRef.current = true;
      return;
    }

    // Check if script tag already exists
    const existingScript = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`);
    if (existingScript) {
      console.log('[SignInToSaveModal] Script tag exists, waiting for load');
      existingScript.addEventListener('load', () => {
        setIsGoogleReady(true);
        scriptLoadedRef.current = true;
      });
      // Also check if it's already loaded
      if (window.google?.accounts?.id) {
        setIsGoogleReady(true);
        scriptLoadedRef.current = true;
      }
      return;
    }

    console.log('[SignInToSaveModal] Loading Google Identity Services script');
    
    const script = document.createElement('script');
    script.src = GOOGLE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    
    script.onload = () => {
      console.log('[SignInToSaveModal] Script loaded');
      setIsGoogleReady(true);
      scriptLoadedRef.current = true;
    };
    
    script.onerror = () => {
      console.error('[SignInToSaveModal] Failed to load Google Identity Services script');
    };
    
    document.head.appendChild(script);
  }, [isOpen]);

  // Initialize Google button when ready
  useEffect(() => {
    if (!isOpen || !isGoogleReady || !googleButtonRef.current || !GOOGLE_CLIENT_ID) return;

    // Small delay to ensure DOM is ready
    const timeoutId = setTimeout(() => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) return;

      console.log('[SignInToSaveModal] Initializing Google button');

      try {
        // Initialize Google Identity Services
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredentialResponse,
          auto_select: false,
          cancel_on_tap_outside: false,
          context: 'signin',
          itp_support: true,
          use_fedcm_for_prompt: false,
        });

        // Render the Google Sign-In button
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: googleButtonRef.current.offsetWidth || 320,
        });

        console.log('[SignInToSaveModal] Google button rendered');
      } catch (error) {
        console.error('[SignInToSaveModal] Error initializing Google button:', error);
      }
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [isOpen, isGoogleReady, handleGoogleCredentialResponse]);

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200);
  };

  const handleSignIn = () => {
    handleClose();
    navigate('/sign-in');
  };

  const handleCreateAccount = () => {
    handleClose();
    navigate('/sign-up');
  };

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    try {
      await socialSignIn('google');
      handleClose();
    } catch (error) {
      console.error('Google sign-in failed:', error);
      setIsSigningIn(false);
    }
  };

  if (!isOpen) return null;

  const typeLabel = getItemTypeLabel(itemType);
  const TypeIcon = () => getItemTypeIcon(itemType);

  // Use portal to render modal at document body level (prevents rendering inside cards/links)
  return createPortal(
    <div 
      className={`save-modal__overlay ${isClosing ? 'save-modal__overlay--closing' : ''}`} 
      onClick={handleClose}
    >
      <div 
        className={`save-modal ${isClosing ? 'save-modal--closing' : ''}`} 
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-modal-title"
      >
        <button 
          className="save-modal__close" 
          onClick={handleClose} 
          aria-label="Close modal"
        >
          <X size={20} />
        </button>

        {/* Icon Header */}
        <div className="save-modal__icon-header">
          <div className="save-modal__icon-circle">
            <TypeIcon />
          </div>
        </div>

        {/* Content */}
        <div className="save-modal__content">
          <h2 id="save-modal-title" className="save-modal__title">
            Sign in to save this {typeLabel}
          </h2>
          
          {itemName && (
            <p className="save-modal__item-name">{itemName}</p>
          )}
          
          <p className="save-modal__description">
            Create a free account to save {typeLabel}s, get price alerts, and access your research from any device.
          </p>

          {/* Preview Image (optional) */}
          {itemImage && (
            <div className="save-modal__preview">
              <img src={itemImage} alt={itemName || `${typeLabel} preview`} />
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="save-modal__actions">
          {/* Social Sign In */}
          <div className="save-modal__social">
            {GOOGLE_CLIENT_ID ? (
              <div
                ref={googleButtonRef}
                className="save-modal__google-btn-container"
                style={{ minHeight: '44px' }}
              />
            ) : (
              <button
                className="save-modal__social-btn save-modal__social-btn--google"
                onClick={handleGoogleLogin}
                disabled={isSigningIn}
              >
                <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
                  <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z" />
                  <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z" />
                  <path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3z" />
                  <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12z" />
                </svg>
                {isSigningIn ? 'Signing in...' : 'Continue with Google'}
              </button>
            )}
          </div>

          <div className="save-modal__divider">
            <span>or</span>
          </div>

          {/* Email Sign In/Up */}
          <button 
            className="save-modal__btn save-modal__btn--primary"
            onClick={handleCreateAccount}
          >
            Create Free Account
          </button>
          
          <button 
            className="save-modal__btn save-modal__btn--secondary"
            onClick={handleSignIn}
          >
            Sign In
          </button>
        </div>

        {/* Terms */}
        <p className="save-modal__terms">
          By continuing, you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>
        </p>
      </div>
    </div>,
    document.body
  );
};

export default SignInToSaveModal;
