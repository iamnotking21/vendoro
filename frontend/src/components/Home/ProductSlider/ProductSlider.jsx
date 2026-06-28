import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import Slider from 'react-slick';
import { getRandomProducts } from '../../../utils/functions';
import { settings } from '../DealSlider/DealSlider';
import Product from './Product';

const ProductSlider = ({ title, tagline }) => {

    const { loading, products } = useSelector((state) => state.products);

    // recompute the random selection only when the product list changes,
    // not on every unrelated re-render
    const items = useMemo(
        () => (products ? getRandomProducts(products, 12) : []),
        [products]
    );

    return (
        <section className="bg-white w-full shadow-card rounded-xl overflow-hidden">
            {/* <!-- header --> */}
            <div className="flex px-6 py-4 justify-between items-center">
                <div className="title flex flex-col gap-0.5">
                    <h1 className="text-xl font-semibold font-display text-ink">{title}</h1>
                    <p className="text-sm text-ink-muted">{tagline}</p>
                </div>
                <Link to="/products" className="bg-brand-gradient text-xs font-semibold text-white px-5 py-2.5 rounded-lg shadow-brand-glow uppercase transition-all duration-200 hover:brightness-105 hover:-translate-y-px active:translate-y-0">view all</Link>
            </div>
            <hr className="border-surface-border" />
            {loading ? null :
                <Slider {...settings} className="flex items-center justify-between p-1">
                    {items.map((product) => (
                        <Product {...product} key={product._id} />
                    ))}
                </Slider>
            }

        </section>
    );
};

export default ProductSlider;
