// Content-page registry. One generic <ContentPage> component renders any entry
// here keyed by its URL slug (/pages/:slug), so the 16 informational footer
// links don't each need a hand-built component. Copy is realistic placeholder
// text for a demo storefront — it intentionally does NOT link out to the real
// flipkart.com. Each section is { heading, body[] } where body is an array of
// paragraphs.
//
// To add a page: add a slug here and a footer link pointing at /pages/<slug>.

const contentPages = {
  about: {
    title: "About Us",
    group: "Company",
    intro:
      "We are a demo e-commerce marketplace built to showcase a modern, end-to-end online shopping experience — from discovery and checkout to order tracking and support.",
    sections: [
      {
        heading: "Our story",
        body: [
          "What began as a single-category store has grown into a full marketplace spanning electronics, fashion, home, and everyday essentials. Our mission is simple: make quality products accessible, affordable, and a delight to buy.",
          "Every feature on this platform — search, wishlists, coupons, gift cards, real-time order updates, and 24x7 support — exists to make your shopping faster and more trustworthy.",
        ],
      },
      {
        heading: "What we value",
        body: [
          "Customer obsession, transparent pricing, and reliable delivery. We measure success by repeat shoppers, not one-time clicks.",
        ],
      },
    ],
  },

  careers: {
    title: "Careers",
    group: "Company",
    intro:
      "Build the future of commerce with us. We hire curious, customer-first people across engineering, design, operations, and support.",
    sections: [
      {
        heading: "Why work here",
        body: [
          "Ownership from day one, mentorship from experienced builders, and the chance to ship features used by shoppers every day.",
          "This is a demo careers page — there are no live openings to apply for here. In a production store, this is where current roles and the application flow would live.",
        ],
      },
      {
        heading: "How we hire",
        body: [
          "A short intro call, a practical exercise relevant to the role, and a team conversation. No trick questions — just real work.",
        ],
      },
    ],
  },

  stories: {
    title: "Flipkart Stories",
    group: "Company",
    intro:
      "News, product updates, and behind-the-scenes stories about how the marketplace is built and the people who build it.",
    sections: [
      {
        heading: "From the newsroom",
        body: [
          "Feature launches, seller success stories, and engineering deep-dives would be published here in a live store.",
          "This is placeholder content for the demo. Check back for updates on what's new on the platform.",
        ],
      },
    ],
  },

  press: {
    title: "Press",
    group: "Company",
    intro:
      "Media resources and company announcements. For press enquiries, please reach out through our support channel.",
    sections: [
      {
        heading: "Media enquiries",
        body: [
          "Journalists and partners looking for official statements, brand assets, or interviews can contact us via the Help Center.",
          "Official announcements and press releases would be archived on this page in a production store.",
        ],
      },
    ],
  },

  wholesale: {
    title: "Flipkart Wholesale",
    group: "Company",
    intro:
      "Our B2B wholesale arm helps kiranas, retailers, and small businesses source inventory at competitive prices.",
    sections: [
      {
        heading: "Buy in bulk",
        body: [
          "Wholesale pricing, business credit, and bulk logistics designed for retailers and resellers.",
          "This demo page describes the offering; the full wholesale ordering experience is not part of this storefront.",
        ],
      },
    ],
  },

  corporate: {
    title: "Corporate Information",
    group: "Company",
    intro:
      "Legal and corporate details for the entity operating this marketplace.",
    sections: [
      {
        heading: "Entity details",
        body: [
          "Registered Office: Buildings Alyssa, Begonia & Clove, Embassy Tech Village, Outer Ring Road, Devarabeesanahalli Village, Bengaluru, 560103, Karnataka, India.",
          "CIN: U51109KA2012PTC066107. Telephone: 1800 202 9898. These details are illustrative for the demo.",
        ],
      },
    ],
  },

  payments: {
    title: "Payments",
    group: "Help",
    intro:
      "Everything about how payments work on the platform — accepted methods, security, and saved instruments.",
    sections: [
      {
        heading: "Accepted methods",
        body: [
          "Credit and debit cards, UPI, net banking, gift cards, and cash on delivery (where available). You can save UPI IDs and cards for faster checkout from your account.",
        ],
      },
      {
        heading: "Is it safe?",
        body: [
          "Card and UPI details are handled over encrypted connections, and we never store full card numbers or CVV. See our Security page for more.",
        ],
      },
    ],
  },

  shipping: {
    title: "Shipping",
    group: "Help",
    intro:
      "How orders are shipped, delivery timelines, and tracking.",
    sections: [
      {
        heading: "Delivery timelines",
        body: [
          "Standard delivery typically arrives within 2–7 business days depending on your pin code and the seller's location. Estimated dates are shown at checkout.",
        ],
      },
      {
        heading: "Tracking your order",
        body: [
          "Track live status from Orders in your account. You'll also receive real-time notifications as your order progresses.",
        ],
      },
    ],
  },

  "returns-help": {
    title: "Cancellation & Returns",
    group: "Help",
    intro:
      "How to cancel an order or request a return, and what to expect.",
    sections: [
      {
        heading: "Cancellations",
        body: [
          "Orders can be cancelled before they are shipped from your Orders page. Once shipped, you can request a return instead.",
        ],
      },
      {
        heading: "Returns",
        body: [
          "Most items are eligible for return within the return window shown on the product page. Refunds are issued to your original payment method. See the full Return Policy for specifics.",
        ],
      },
    ],
  },

  "return-policy": {
    title: "Return Policy",
    group: "Policy",
    intro:
      "The terms governing returns, replacements, and refunds.",
    sections: [
      {
        heading: "Eligibility",
        body: [
          "Return eligibility and the return window vary by category and are displayed on each product page. Items must be unused and in original packaging unless they arrived damaged or defective.",
        ],
      },
      {
        heading: "Refunds",
        body: [
          "Approved refunds are processed to the original payment method, typically within 5–7 business days of the returned item being received and inspected.",
          "This is a demo policy for illustration and is not legal advice.",
        ],
      },
    ],
  },

  terms: {
    title: "Terms Of Use",
    group: "Policy",
    intro:
      "The terms and conditions governing your use of this platform.",
    sections: [
      {
        heading: "Using the platform",
        body: [
          "By browsing or purchasing, you agree to use the platform lawfully and not to misuse, disrupt, or attempt to gain unauthorized access to any part of the service.",
        ],
      },
      {
        heading: "Accounts & orders",
        body: [
          "You are responsible for the security of your account credentials. Pricing and availability are subject to change, and we may cancel orders in cases of error or suspected fraud.",
          "This is illustrative placeholder content for the demo and is not a binding legal agreement.",
        ],
      },
    ],
  },

  security: {
    title: "Security",
    group: "Policy",
    intro:
      "How we protect your account and your payment information.",
    sections: [
      {
        heading: "Account security",
        body: [
          "Sessions use signed, http-only cookies with token rotation, and changing your password signs out other devices. Choose a strong, unique password and never share it.",
        ],
      },
      {
        heading: "Payment security",
        body: [
          "Payments are processed over encrypted connections. We never store full card numbers or CVV. Report anything suspicious through the Help Center.",
        ],
      },
    ],
  },

  privacy: {
    title: "Privacy Policy",
    group: "Policy",
    intro:
      "What data we collect, why, and how you stay in control.",
    sections: [
      {
        heading: "What we collect",
        body: [
          "Account details you provide (name, email, addresses), order history, and basic usage data needed to operate the store and improve your experience.",
        ],
      },
      {
        heading: "Your choices",
        body: [
          "You can view and update your profile, manage saved addresses and payment instruments, and control notification preferences from your account.",
          "This is a demo privacy statement for illustration only.",
        ],
      },
    ],
  },

  epr: {
    title: "EPR Compliance",
    group: "Policy",
    intro:
      "Our commitment to Extended Producer Responsibility for e-waste and packaging.",
    sections: [
      {
        heading: "E-waste & packaging",
        body: [
          "We support responsible disposal and recycling of electronic waste and aim to reduce packaging waste across the supply chain.",
          "This page is illustrative for the demo and outlines the kind of compliance information a marketplace would publish.",
        ],
      },
    ],
  },
};

export default contentPages;
