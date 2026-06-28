// Refund hook abstraction. Keeps the money-movement decision in one place and
// out of the controllers. Idempotency is enforced by the caller via order/return
// state guards (refund.status must be 'None' before this runs).
//
// COD: no online money ever moved, so a refund is settled instantly (the customer
//      simply isn't charged / is reimbursed out-of-band). status -> 'Completed'.
// Prepaid (PAYTM): a real gateway refund must be issued. The Paytm Refund API call
//      belongs HERE. Until that integration lands, we record a 'Pending' intent
//      with the amount so finance/ops can reconcile and an admin can see it.
//
// >>> PAYTM REFUND INTEGRATION POINT <<<
// Replace the prepaid branch with a call to Paytm's /refund/apply (txnId =
// order.paymentInfo.id, refId = idempotencyKey) and map its response to
// { status, gatewayRefundId }.
function issueRefund(order, amount, idempotencyKey) {
    if (order.paymentMethod === 'COD') {
        return {
            status: 'Completed',
            method: 'COD',
            gatewayRefundId: null,
            amount,
        };
    }

    // Prepaid: record intent. gatewayRefundId stays null until the real call lands.
    return {
        status: 'Pending',
        method: order.paymentMethod,
        gatewayRefundId: null,
        amount,
    };
}

module.exports = { issueRefund };
