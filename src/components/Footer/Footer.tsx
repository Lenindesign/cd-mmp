import { Facebook, Twitter, Instagram, Youtube, Mail, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BEST_BUYING_DEALS_PATH, ZERO_PERCENT_APR_DEALS_PATH, CASH_BACK_DEALS_PATH, EV_INCENTIVES_PATH, EV_INCENTIVE_SAMPLES_PATH } from '../../constants/dealRoutes';
import { Button } from '../Button';
import { useCarFinder } from '../../contexts/CarFinderContext';
import './Footer.css';

interface FooterProps {
  onAccountPromptOpen?: () => void;
}

const STORYBOOK_URL = 'https://lenindesign.github.io/cd-mmp/';

const DESIGN_SYSTEM_STORYBOOK_URL =
  'https://lenindesign.github.io/cd-mmp/?path=/docs/introduction--docs';

const MARKET_INTELLIGENCE_STORYBOOK_URL =
  'https://lenindesign.github.io/cd-mmp/?path=/story/marketplace-marketintelligencesnapshot--kia-forte-feedback-review';

const Footer = ({ onAccountPromptOpen }: FooterProps) => {
  const { carFinderEnabled, toggleCarFinder } = useCarFinder();
  const footerLinks = [
    {
      title: 'New Cars',
      links: [
        { label: 'Car Rankings', path: '/rankings' },
        { label: 'SUV Rankings', path: '/rankings' },
        { label: 'SUV Rankings Control', path: '/rankings/suv?variant=cd-control' },
        { label: 'SUV Rankings Control B', path: '/rankings/suv?variant=cd-control-b' },
        { label: 'SUV Rankings Incentive Nav', path: '/rankings/suv?variant=incentive-subnav' },
        { label: 'Truck Rankings', path: '/rankings' },
        { label: 'Buying Deals', path: BEST_BUYING_DEALS_PATH },
        { label: 'Lease Deals', path: '/deals/lease' },
        { label: 'EV Incentives', path: EV_INCENTIVES_PATH },
        { label: '0% APR Deals', path: ZERO_PERCENT_APR_DEALS_PATH },
        { label: 'Cash Back Deals', path: CASH_BACK_DEALS_PATH },
      ],
    },
    {
      title: 'Deals by Make',
      links: [
        { label: 'Chevrolet Deals', path: '/chevrolet/deals-incentives' },
        { label: 'Toyota Deals', path: '/toyota/deals-incentives' },
        { label: 'Honda Deals', path: '/honda/deals-incentives' },
        { label: 'Ford Deals', path: '/ford/deals-incentives' },
        { label: 'Hyundai Deals', path: '/hyundai/deals-incentives' },
        { label: 'Chevrolet Lease Deals', path: '/chevrolet/lease-deals' },
        { label: 'Toyota Lease Deals', path: '/toyota/lease-deals' },
        { label: 'Honda Lease Deals', path: '/honda/lease-deals' },
      ],
    },
    {
      title: 'Research',
      links: [
        { label: 'Compare Vehicles', path: '/compare' },
        { label: 'Car Reviews', path: '/vehicles' },
        { label: 'Road Tests', path: '/vehicles' },
        { label: 'Buyer\'s Guide', path: '/vehicles' },
        { label: 'Best Cars Lists', path: '/rankings' },
        { label: 'Payment Calculator', path: '/financing' },
        { label: 'Auto Loan Calculator', path: '/auto-loan-calculator' },
        { label: 'All-in-One Payment Calculator', path: '/auto-loan-calculator/all-in-one' },
        { label: 'Budget Payment Calculator', path: '/auto-loan-calculator/all-in-one-budget' },
        { label: 'Advanced payment calculator', path: '/auto-loan-calculator/light' },
        { label: 'Step-by-step payment estimate', path: '/auto-loan-calculator/light-steps' },
        { label: 'Step-by-step estimate v2', path: '/auto-loan-calculator/light-steps2' },
        { label: 'Step-by-step estimate QA', path: '/auto-loan-calculator/light-steps-qa' },
        { label: 'Step-by-step feedback QA · Trade', path: '/auto-loan-calculator/light-steps/trade' },
        { label: 'Vehicle Type Grid', path: '/auto-loan-calculator/light-steps/vehicle?bodyStyles=grid' },
        { label: 'AI Lease vs Buy Analyzer', path: '/auto-loan-calculator/lease-vs-buy-ai' },
        { label: 'Car Finder', path: '/vehicles' },
      ],
    },
    {
      title: 'News',
      links: [
        { label: 'Latest News', path: '/news' },
        { label: 'Industry News', path: '/news' },
        { label: 'Future Cars', path: '/news' },
        { label: 'Auto Shows', path: '/news' },
        { label: 'Motorsports', path: '/news' },
      ],
    },
    {
      title: 'Prototypes',
      links: [
        { label: 'Local Signals (Original)', path: '/2026/Honda/CR-V?marketExperience=classic' },
        { label: 'Design System', path: DESIGN_SYSTEM_STORYBOOK_URL, external: true },
        { label: 'Market Intelligence Storybook', path: MARKET_INTELLIGENCE_STORYBOOK_URL, external: true },
        { label: 'Honda Accord (Concept)', path: '/2026/Honda/Accord/concept' },
        { label: 'Honda Accord (Standard)', path: '/2026/Honda/Accord' },
        { label: 'Mazda CX-5', path: '/2026/Mazda/CX-5/concept' },
        { label: 'Toyota Brand Hub', path: '/brands/toyota' },
        { label: 'Vehicle Ranking', path: '/rankings' },
        { label: 'Rate Your Car', path: '/rate-your-car' },
        { label: 'Chatbot Experience Guide', path: '/chatbot-experience' },
        { label: 'Market Snapshot Concepts', path: '/market-snapshot-concepts' },
        { label: 'Local Signals 2', path: '/local-signals-2' },
        { label: 'EV Incentives Page', path: EV_INCENTIVES_PATH },
        { label: 'EV Incentive Card Samples', path: EV_INCENTIVE_SAMPLES_PATH },
        { label: 'EV Incentives Experience Guide', path: '/ev-incentives-experience' },
        { label: 'CPO Integration Journey', path: '/cpo-integration' },
        { label: 'Used MMP Shopping CTAs', path: '/2025/Chevrolet/Trax' },
        { label: 'Autotrader Inventory & Photos', path: '/autotrader-inventory-test' },
        { label: 'Market Snapshot (New Car)', path: '/2026/Chevrolet/Trax#market-intelligence-snapshot' },
        { label: 'Local Market Snapshot (Focused)', path: '/2026/Chevrolet/Trax?marketSnapshot=focused#market-intelligence-snapshot' },
        { label: 'Market Snapshot (Used Car)', path: '/2025/Chevrolet/Trax#market-intelligence-snapshot' },
        { label: 'Payment Estimate Email Mock (New Car)', path: '/payment-estimate-email-mock.html?variant=standard', external: true },
        { label: 'Payment Estimate Email Mock (Used Car)', path: '/payment-estimate-email-mock.html?variant=used-car', external: true },
        { label: 'Payment Estimate Email Mock (Body Style)', path: '/payment-estimate-email-mock.html?variant=body-style', external: true },
        { label: 'Incentives Confirmation Email Mock', path: '/incentives-confirmation-email-mock.html', external: true },
      ],
    },
  ];

  return (
    <footer className="footer">
      <div className="footer__main">
        <div className="container">
          <div className="footer__grid">
            <div className="footer__brand">
              <a href="/" className="footer__logo">
                <span className="footer__logo-text">CAR AND DRIVER</span>
              </a>
              <p className="footer__tagline">
                The authoritative source for car reviews, ratings, and comparisons since 1955.
              </p>
              
              <div className="footer__social">
                <a href="#" className="footer__social-link" aria-label="Facebook">
                  <Facebook size={20} />
                </a>
                <a href="#" className="footer__social-link" aria-label="Twitter">
                  <Twitter size={20} />
                </a>
                <a href="#" className="footer__social-link" aria-label="Instagram">
                  <Instagram size={20} />
                </a>
                <a href="#" className="footer__social-link" aria-label="YouTube">
                  <Youtube size={20} />
                </a>
              </div>
              
              <div className="footer__newsletter">
                <h4 className="footer__newsletter-title">Stay Updated</h4>
                <div className="footer__newsletter-form">
                  <input 
                    type="email" 
                    placeholder="Enter your email"
                    className="footer__newsletter-input"
                  />
                  <Button 
                    variant="primary" 
                    size="small"
                    className="footer__newsletter-btn"
                    iconLeft={<Mail size={18} />}
                    aria-label="Subscribe"
                  />
                </div>
              </div>
            </div>
            
            {footerLinks.map((section, index) => (
              <div key={index} className="footer__section">
                <h3 className="footer__section-title">{section.title}</h3>
                <ul className="footer__section-links">
                  {section.links.map((link, linkIndex) => (
                    <li key={linkIndex}>
                      {link.external ? (
                        <a href={link.path} className="footer__link" target="_blank" rel="noopener noreferrer">{link.label}</a>
                      ) : (
                        <Link to={link.path} className="footer__link">{link.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      <div className="footer__bottom">
        <div className="container">
          <div className="footer__bottom-content">
            <p className="footer__copyright">
              © {new Date().getFullYear()} Car and Driver. All rights reserved.
            </p>
            <div className="footer__legal">
              <button
                type="button"
                className={`footer__legal-link footer__legal-link--button footer__chat-toggle${carFinderEnabled ? ' footer__chat-toggle--active' : ''}`}
                onClick={toggleCarFinder}
                aria-pressed={carFinderEnabled}
                aria-label={carFinderEnabled ? 'Deactivate chatbot' : 'Activate chatbot'}
              >
                <MessageCircle size={14} aria-hidden />
                {carFinderEnabled ? 'Deactivate chatbot' : 'Activate chatbot'}
              </button>
              {onAccountPromptOpen && (
                <button
                  type="button"
                  className="footer__legal-link footer__legal-link--button"
                  onClick={onAccountPromptOpen}
                >
                  Create Account
                </button>
              )}
              <a href="#" className="footer__legal-link">Privacy Policy</a>
              <a href="#" className="footer__legal-link">Terms of Use</a>
              <a href="#" className="footer__legal-link">Cookie Policy</a>
              <a href="#" className="footer__legal-link">Accessibility</a>
              <a href={DESIGN_SYSTEM_STORYBOOK_URL} className="footer__legal-link" target="_blank" rel="noopener noreferrer">Design System</a>
              <a href={STORYBOOK_URL} className="footer__legal-link" target="_blank" rel="noopener noreferrer">Storybook</a>
              <a href={MARKET_INTELLIGENCE_STORYBOOK_URL} className="footer__legal-link" target="_blank" rel="noopener noreferrer">Market Intelligence Storybook</a>
              <Link to="/rankings" className="footer__legal-link">Vehicle Ranking</Link>
              <Link to="/admin/vehicle-ratings" className="footer__legal-link">Editor Portal</Link>
              <Link to="/admin/feedback" className="footer__legal-link">Comments Dashboard</Link>
              <Link to="/2026/Chevrolet/Trax?offersVersion=a" className="footer__legal-link">Incentives Version A</Link>
              <Link to="/2026/Chevrolet/Trax?modalVersion=b" className="footer__legal-link">Modal Version B</Link>
              <Link to="/2026/Chevrolet/Trax#market-intelligence-snapshot" className="footer__legal-link">Market Snapshot New</Link>
              <Link to="/2025/Chevrolet/Trax#market-intelligence-snapshot" className="footer__legal-link">Market Snapshot Used</Link>
              <Link to="/2026/Chevrolet/Trax/snapshot-v3#market-intelligence-snapshot" className="footer__legal-link">Market Snapshot Graphic Only</Link>
              <Link to="/local-signals-2" className="footer__legal-link">Local Signals 2</Link>
              <Link to={EV_INCENTIVES_PATH} className="footer__legal-link">EV Incentives</Link>
              <Link to="/ev-incentives-experience" className="footer__legal-link">EV Experience Guide</Link>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
