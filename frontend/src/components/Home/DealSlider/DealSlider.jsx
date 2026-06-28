import { useMemo } from 'react';
import Product from './Product';
import Slider from 'react-slick';
import { NextBtn, PreviousBtn } from '../Banner/Banner';
import { Link } from 'react-router-dom';
import { offerProducts } from '../../../utils/constants';
import { getRandomProducts } from '../../../utils/functions';

export const settings = {
    dots: false,
    infinite: false,
    speed: 500,
    slidesToShow: 6,
    slidesToScroll: 6,
    initialSlide: 1,
    swipe: false,
    prevArrow: <PreviousBtn />,
    nextArrow: <NextBtn />,
    responsive: [
        {
            breakpoint: 1024,
            settings: {
                slidesToShow: 3,
                slidesToScroll: 3
            }
        },
        {
            breakpoint: 600,
            settings: {
                slidesToShow: 2,
                slidesToScroll: 2
            }
        },
        {
            breakpoint: 480,
            settings: {
                slidesToShow: 1,
                slidesToScroll: 1
            }
        }
    ]
};

const DealSlider = ({ title }) => {
    // compute the random selection once per mount instead of on every render
    const items = useMemo(() => getRandomProducts(offerProducts, 12), []);
    return (
        <section className="bg-white w-full shadow-card rounded-xl overflow-hidden">
            {/* <!-- header --> */}
            <div className="flex px-6 py-4 justify-between items-center">
                <h1 className="text-xl font-semibold font-display text-ink">{title}</h1>
                <Link to="/products" className="bg-brand-gradient text-xs font-semibold text-white px-5 py-2.5 rounded-lg shadow-brand-glow transition-all duration-200 hover:brightness-105 hover:-translate-y-px active:translate-y-0">VIEW ALL</Link>
            </div>
            <hr className="border-surface-border" />
            {/* <!-- header --> */}

                <Slider {...settings}>
                    {items.map((item, i) => (
                        <Product {...item} key={i} />
                    ))}
                </Slider>

        </section>
    );
};

export default DealSlider;
