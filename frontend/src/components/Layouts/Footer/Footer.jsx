import { useEffect, useState } from 'react';
import WorkIcon from '@mui/icons-material/Work';
import StarsIcon from '@mui/icons-material/Stars';
import CardGiftcardIcon from '@mui/icons-material/CardGiftcard';
import HelpIcon from '@mui/icons-material/Help';
import paymentMethods from '../../../assets/images/payment-methods.svg';
import { Link, useLocation } from 'react-router-dom';

// Footer links now resolve to our OWN routes (no dependency on real flipkart.com
// pages). `to` = internal react-router route; `href` = genuine external site
// (social only) opened in a new tab. The 16 informational links map onto the
// generic content-page system at /pages/:slug.
const footerLinks = [
  {
    title: "about",
    links: [
      { name: "Contact Us", to: "/support" },
      { name: "About Us", to: "/pages/about" },
      { name: "Careers", to: "/pages/careers" },
      { name: "Flipkart Stories", to: "/pages/stories" },
      { name: "Press", to: "/pages/press" },
      { name: "Flipkart Wholesale", to: "/pages/wholesale" },
      { name: "Corporate Information", to: "/pages/corporate" },
    ]
  },
  {
    title: "help",
    links: [
      { name: "Payments", to: "/pages/payments" },
      { name: "Shipping", to: "/pages/shipping" },
      { name: "Cancellation & Returns", to: "/pages/returns-help" },
      { name: "FAQ", to: "/help-center" },
    ]
  },
  {
    title: "policy",
    links: [
      { name: "Return Policy", to: "/pages/return-policy" },
      { name: "Terms Of Use", to: "/pages/terms" },
      { name: "Security", to: "/pages/security" },
      { name: "Privacy", to: "/pages/privacy" },
      { name: "Sitemap", to: "/sitemap" },
      { name: "EPR Compliance", to: "/pages/epr" },
    ]
  },
  {
    title: "social",
    links: [
      { name: "Facebook", href: "https://www.facebook.com/flipkart" },
      { name: "Twitter", href: "https://twitter.com/flipkart" },
      { name: "YouTube", href: "https://www.youtube.com/flipkart" },
    ]
  }
]

const Footer = () => {

  const location = useLocation();
  const [adminRoute, setAdminRoute] = useState(false);

  useEffect(() => {
    setAdminRoute(location.pathname.split("/", 2).includes("admin"))
  }, [location]);

  return (
    <>
      {!adminRoute && (
        <>
          <footer className="mt-20 w-full py-1 sm:py-6 px-4 sm:px-12 bg-dark-gradient text-white text-xs border-b border-white/10 flex flex-col sm:flex-row overflow-hidden">
            <div className="w-full sm:w-7/12 flex flex-col sm:flex-row">

              {footerLinks.map((el, i) => (
                <div className="w-full sm:w-1/5 flex flex-col gap-2 my-3 sm:my-6 ml-5" key={i}>
                  <h2 className="text-primary-grey mb-2 uppercase tracking-wider font-semibold">{el.title}</h2>
                  {el.links.map((item, i) => (
                    item.href ? (
                      <a href={item.href} target="_blank" rel="noopener noreferrer" className="text-gray-300 hover:text-white transition-colors w-fit" key={i}>{item.name}</a>
                    ) : (
                      <Link to={item.to} className="text-gray-300 hover:text-white transition-colors w-fit" key={i}>{item.name}</Link>
                    )
                  ))}

                </div>
              ))}

            </div>

            <div className="border-white/10 h-36 w-1 border-l mr-5 mt-6 hidden sm:block"></div>
            <div className="w-full sm:w-5/12 my-6 mx-5 sm:mx-0 flex flex-col sm:flex-row gap-2 sm:gap-0 justify-between">
              <div className="w-full sm:w-1/2">
                <h2 className="text-primary-grey">Mail Us:</h2>
                <p className="mt-2 leading-5">Flipkart Internet Private Limited,<br />
                  Buildings Alyssa, Begonia &<br />
                  Clove Embassy Tech Village,<br />
                  Outer Ring Road, Devarabeesanahalli Village,<br />
                  Bengaluru, 560103,<br />
                  Karnataka, India
                </p>
              </div>

              <div className="w-full sm:w-1/2">
                <h2 className="text-primary-grey">Registered Office Address:</h2>
                <p className="mt-2 leading-5">Flipkart Internet Private Limited,<br />
                  Buildings Alyssa, Begonia &<br />
                  Clove Embassy Tech Village,<br />
                  Outer Ring Road, Devarabeesanahalli Village,<br />
                  Bengaluru, 560103,<br />
                  Karnataka, India <br />
                  CIN : U51109KA2012PTC066107<br />
                  Telephone: <a className="text-primary-blue" href="tel:18002029898">1800 202 9898</a>
                </p>
              </div>
            </div>

          </footer>
          {/* <!-- footer ends --> */}

          <div className="px-16 py-6 w-full bg-dark-gradient hidden sm:flex justify-between items-center text-sm text-white">
            <Link to="/sell" className="flex items-center gap-2 text-gray-200 hover:text-white transition-colors">
              <span className="text-yellow-400"><WorkIcon sx={{ fontSize: "20px" }} /></span> Sell On Flipkart
            </Link>
            <Link to="/advertise" className="flex items-center gap-2 text-gray-200 hover:text-white transition-colors">
              <span className="text-yellow-400"><StarsIcon sx={{ fontSize: "20px" }} /></span> Advertise
            </Link>
            <Link to="/account/gift-cards" className="flex items-center gap-2 text-gray-200 hover:text-white transition-colors">
              <span className="text-yellow-400"><CardGiftcardIcon sx={{ fontSize: "20px" }} /></span> Gift Cards
            </Link>
            <Link to="/help-center" className="flex items-center gap-2 text-gray-200 hover:text-white transition-colors">
              <span className="text-yellow-400"><HelpIcon sx={{ fontSize: "20px" }} /></span> Help Center
            </Link>

            <span className="text-gray-300">&copy; 2007-{new Date().getFullYear()} Flipkart.com</span>
            <img draggable="false" src={paymentMethods} alt="Card Payment" />
          </div>
        </>
      )}
    </>
  )
};

export default Footer;
