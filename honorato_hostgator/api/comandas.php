<?php
/**
 * API - COMANDAS NUMERADAS & ITENS
 * HostGator Plano M MySQL
 */
require_once __DIR__ . '/config.php';

$pdo = getDatabaseConnection();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    // Listar comandas
    $stmt = $pdo->query("SELECT * FROM comandas ORDER BY (status = 'paga') ASC, number ASC");
    $comandas = $stmt->fetchAll();

    // Buscar itens de cada comanda
    $itemsStmt = $pdo->query("SELECT * FROM comanda_items ORDER BY added_at ASC");
    $allItems = $itemsStmt->fetchAll();

    $itemsByComanda = [];
    foreach ($allItems as $it) {
        $itemsByComanda[$it['comanda_id']][] = [
            'id' => $it['id'],
            'productId' => $it['product_id'],
            'productName' => $it['product_name'],
            'unitPrice' => (float)$it['unit_price'],
            'quantity' => (int)$it['quantity'],
            'notes' => $it['notes'] ?? '',
            'addedAt' => $it['added_at'],
        ];
    }

    $result = array_map(function($c) use ($itemsByComanda) {
        return [
            'id' => $c['id'],
            'number' => (int)$c['number'],
            'identifier' => $c['identifier'],
            'customerName' => $c['customer_name'] ?? '',
            'status' => $c['status'],
            'cashRegisterSessionId' => $c['cash_register_session_id'] ?? null,
            'cancellationReason' => $c['cancellation_reason'] ?? null,
            'cancelledBy' => $c['cancelled_by'] ?? null,
            'cancelledAt' => $c['cancelled_at'] ?? null,
            'openedAt' => $c['opened_at'],
            'closedAt' => $c['closed_at'],
            'notes' => $c['notes'] ?? '',
            'includeServiceCharge' => (bool)$c['include_service_charge'],
            'serviceChargePercent' => (int)$c['service_charge_percent'],
            'paymentMethod' => $c['payment_method'] ?? null,
            'totalPaid' => (float)$c['total_paid'],
            'items' => $itemsByComanda[$c['id']] ?? [],
        ];
    }, $comandas);

    sendResponse($result);
}

if ($method === 'POST') {
    $data = getRequestBody();
    $action = $data['action'] ?? 'open';

    // 1. Abrir Nova Comanda
    if ($action === 'open') {
        $id = !empty($data['id']) ? trim($data['id']) : ('cmd-' . round(microtime(true) * 1000));
        $identifier = is_string($data['identifier'] ?? null)
            ? trim($data['identifier'])
            : (is_array($data['identifier'] ?? null) ? trim($data['identifier']['identifier'] ?? 'Balcão') : 'Balcão');
        $customerName = is_string($data['customerName'] ?? null) ? trim($data['customerName']) : '';
        $notes = is_string($data['notes'] ?? null) ? trim($data['notes']) : '';

        // Se o frontend já enviou o número da comanda, usa ele, senão calcula o próximo
        if (!empty($data['number'])) {
            $nextNum = (int)$data['number'];
        } else {
            $numStmt = $pdo->query("SELECT COALESCE(MAX(number), 0) + 1 AS next_num FROM comandas WHERE DATE(opened_at) = CURDATE()");
            $nextNum = (int)$numStmt->fetchColumn();
        }

        $openedAt = !empty($data['openedAt']) ? $data['openedAt'] : date('Y-m-d H:i:s');
        $includeService = isset($data['includeServiceCharge']) ? (int)$data['includeServiceCharge'] : 1;
        $servicePercent = isset($data['serviceChargePercent']) ? (int)$data['serviceChargePercent'] : 10;

        $stmt = $pdo->prepare("INSERT INTO comandas (id, number, identifier, customer_name, status, opened_at, notes, include_service_charge, service_charge_percent)
            VALUES (?, ?, ?, ?, 'aberta', ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE identifier = VALUES(identifier), customer_name = VALUES(customer_name), notes = VALUES(notes)");
        $stmt->execute([$id, $nextNum, $identifier, $customerName, $openedAt, $notes, $includeService, $servicePercent]);

        sendResponse([
            'id' => $id,
            'number' => $nextNum,
            'identifier' => $identifier,
            'customerName' => $customerName,
            'status' => 'aberta',
            'openedAt' => $openedAt,
            'notes' => $notes,
            'includeServiceCharge' => (bool)$includeService,
            'serviceChargePercent' => $servicePercent,
            'items' => [],
        ]);
    }

    // 2. Lançar Item na Comanda
    if ($action === 'add_item') {
        $comandaId = $data['comandaId'] ?? null;
        $productId = $data['productId'] ?? null;
        $quantity = max(1, (int)($data['quantity'] ?? 1));
        $notes = trim($data['notes'] ?? '');

        if (!$comandaId || !$productId) sendError('comandaId e productId obrigatórios');

        // Buscar detalhes do produto
        $prodStmt = $pdo->prepare("SELECT name, price, recipe_ingredients_json FROM products WHERE id = ?");
        $prodStmt->execute([$productId]);
        $prod = $prodStmt->fetch();
        if (!$prod) sendError('Produto não encontrado');

        $itemId = !empty($data['itemId']) ? trim($data['itemId']) : ('item-' . round(microtime(true) * 1000));
        $now = !empty($data['addedAt']) ? $data['addedAt'] : date('Y-m-d H:i:s');

        $stmt = $pdo->prepare("INSERT INTO comanda_items (id, comanda_id, product_id, product_name, unit_price, quantity, notes, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), notes = VALUES(notes)");
        $stmt->execute([$itemId, $comandaId, $productId, $prod['name'], $prod['price'], $quantity, $notes, $now]);

        // Reduzir estoque de garrafas proporcionalmente se houver ficha técnica
        if (!empty($prod['recipe_ingredients_json'])) {
            $recipes = json_decode($prod['recipe_ingredients_json'], true);
            if (is_array($recipes)) {
                foreach ($recipes as $r) {
                    $bId = $r['bottleId'] ?? null;
                    $mlPerDrink = (int)($r['mlPerDrink'] ?? 0);
                    $totalMlNeeded = $mlPerDrink * $quantity;

                    if ($bId && $totalMlNeeded > 0) {
                        // Descontar da garrafa aberta e repor da reserva se zerar
                        $bStmt = $pdo->prepare("SELECT bottle_capacity_ml, open_bottle_current_ml, sealed_bottles_count FROM bottles WHERE id = ?");
                        $bStmt->execute([$bId]);
                        $bot = $bStmt->fetch();

                        if ($bot) {
                            $curMl = (int)$bot['open_bottle_current_ml'];
                            $capMl = (int)$bot['bottle_capacity_ml'];
                            $sealed = (int)$bot['sealed_bottles_count'];

                            if ($curMl >= $totalMlNeeded) {
                                $newMl = $curMl - $totalMlNeeded;
                                $upd = $pdo->prepare("UPDATE bottles SET open_bottle_current_ml = ? WHERE id = ?");
                                $upd->execute([$newMl, $bId]);
                            } else {
                                $remainingNeed = $totalMlNeeded - $curMl;
                                $bottlesToOpen = (int)ceil($remainingNeed / $capMl);
                                $actualOpen = min($sealed, $bottlesToOpen);
                                $newSealed = max(0, $sealed - $actualOpen);
                                $newMl = max(0, ($curMl + ($actualOpen * $capMl)) - $totalMlNeeded);

                                $upd = $pdo->prepare("UPDATE bottles SET open_bottle_current_ml = ?, sealed_bottles_count = ? WHERE id = ?");
                                $upd->execute([$newMl, $newSealed, $bId]);
                            }
                        }
                    }
                }
            }
        }

        sendResponse(['itemId' => $itemId, 'message' => 'Item lançado com sucesso!']);
    }

    // 3. Remover Item da Comanda
    if ($action === 'remove_item') {
        $itemId = $data['itemId'] ?? null;
        if (!$itemId) sendError('itemId obrigatório');
        $stmt = $pdo->prepare("DELETE FROM comanda_items WHERE id = ?");
        $stmt->execute([$itemId]);
        sendResponse(['deletedItem' => $itemId]);
    }

    // 4. Alterar Status (ex: pedir conta)
    if ($action === 'update_status') {
        $comandaId = $data['comandaId'] ?? null;
        $status = $data['status'] ?? 'aberta';
        if (!$comandaId) sendError('comandaId obrigatório');
        $stmt = $pdo->prepare("UPDATE comandas SET status = ? WHERE id = ?");
        $stmt->execute([$status, $comandaId]);
        sendResponse(['updatedStatus' => $status]);
    }

    // 4B. Cancelar Comanda com Motivo
    if ($action === 'cancel') {
        $comandaId = $data['comandaId'] ?? null;
        $reason = trim($data['reason'] ?? '');
        $cancelledBy = trim($data['cancelledBy'] ?? 'Administrador');
        if (!$comandaId) sendError('comandaId obrigatório');
        $now = date('Y-m-d H:i:s');

        $stmt = $pdo->prepare("UPDATE comandas SET status = 'cancelada', closed_at = ? WHERE id = ?");
        $stmt->execute([$now, $comandaId]);

        try {
            $cStmt = $pdo->prepare("UPDATE comandas SET cancellation_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ?");
            $cStmt->execute([$reason, $cancelledBy, $now, $comandaId]);
        } catch (Exception $e) {}

        sendResponse(['cancelled' => true, 'comandaId' => $comandaId]);
    }

    // 5. Alternar Taxa de Serviço
    if ($action === 'toggle_service') {
        $comandaId = $data['comandaId'] ?? null;
        if (!$comandaId) sendError('comandaId obrigatório');
        $stmt = $pdo->prepare("UPDATE comandas SET include_service_charge = NOT include_service_charge WHERE id = ?");
        $stmt->execute([$comandaId]);
        sendResponse(['toggledService' => true]);
    }

    // 6. Fechar Comanda com Pagamento no Caixa
    if ($action === 'close_and_pay') {
        $comandaId = $data['comandaId'] ?? null;
        $paymentMethod = $data['paymentMethod'] ?? 'pix';
        $amountReceived = isset($data['amountReceived']) ? (float)$data['amountReceived'] : null;
        $splitsJson = !empty($data['paymentSplits']) ? json_encode($data['paymentSplits'], JSON_UNESCAPED_UNICODE) : null;

        if (!$comandaId) sendError('comandaId obrigatório');

        // Calcular total da comanda
        $cStmt = $pdo->prepare("SELECT * FROM comandas WHERE id = ?");
        $cStmt->execute([$comandaId]);
        $comanda = $cStmt->fetch();
        if (!$comanda) sendError('Comanda não encontrada');

        // Impede fechar a mesma comanda mais de uma vez
        if ($comanda['status'] === 'paga') {
            sendResponse(['paid' => true, 'alreadyPaid' => true, 'total' => (float)$comanda['total_paid']]);
        }

        $iStmt = $pdo->prepare("SELECT product_name, unit_price, quantity FROM comanda_items WHERE comanda_id = ?");
        $iStmt->execute([$comandaId]);
        $items = $iStmt->fetchAll();

        $subtotal = 0;
        $summary = [];
        foreach ($items as $it) {
            $subtotal += ((float)$it['unit_price'] * (int)$it['quantity']);
            $summary[] = ['name' => $it['product_name'], 'quantity' => (int)$it['quantity'], 'price' => (float)$it['unit_price']];
        }

        $serviceCharge = $comanda['include_service_charge'] ? ($subtotal * 0.10) : 0.00;
        $discountAmount = isset($data['discountAmount']) ? max(0, (float)$data['discountAmount']) : 0.00;
        $totalToPay = max(0, $subtotal + $serviceCharge - $discountAmount);
        $changeGiven = ($paymentMethod === 'dinheiro' && $amountReceived && $amountReceived > $totalToPay) ? ($amountReceived - $totalToPay) : 0.00;

        $now = date('Y-m-d H:i:s');

        // Atualizar comanda para 'paga'
        $upd = $pdo->prepare("UPDATE comandas SET status = 'paga', closed_at = ?, payment_method = ?, total_paid = ? WHERE id = ?");
        $upd->execute([$now, $paymentMethod, $totalToPay, $comandaId]);

        // Criar registro de transação financeira
        $txId = 'tx-cmd-' . round(microtime(true) * 1000);
        $tStmt = $pdo->prepare("INSERT INTO transactions (id, comanda_id, comanda_number, type, description, amount, service_charge_amount, payment_method, payment_splits_json, amount_received, change_given, items_summary_json, timestamp)
            VALUES (?, ?, ?, 'comanda_fechada', ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $desc = "Fechamento Comanda #{$comanda['number']} - {$comanda['identifier']}";
        $tStmt->execute([
            $txId, $comandaId, $comanda['number'], $desc, $totalToPay, $serviceCharge,
            $paymentMethod, $splitsJson, $amountReceived, $changeGiven,
            json_encode($summary, JSON_UNESCAPED_UNICODE), $now
        ]);

        // Atualizar saldo e distribuição por forma de pagamento do caixa
        $cRow = $pdo->query("SELECT by_payment_method_json FROM cash_register WHERE id = 1")->fetch();
        $byPm = json_decode($cRow['by_payment_method_json'] ?? '{}', true) ?: ['pix' => 0, 'cartao_credito' => 0, 'cartao_debito' => 0, 'dinheiro' => 0, 'misto' => 0];
        $cashDelta = 0.0;

        if (!empty($data['paymentSplits']) && is_array($data['paymentSplits'])) {
            foreach ($data['paymentSplits'] as $sp) {
                $m = $sp['method'] ?? 'pix';
                $amt = (float)($sp['amount'] ?? 0);
                $byPm[$m] = ($byPm[$m] ?? 0) + $amt;
                if ($m === 'dinheiro') $cashDelta += $amt;
            }
        } else {
            $byPm[$paymentMethod] = ($byPm[$paymentMethod] ?? 0) + $totalToPay;
            if ($paymentMethod === 'dinheiro') $cashDelta += $totalToPay;
        }
        $byPmJson = json_encode($byPm, JSON_UNESCAPED_UNICODE);

        $uStmt = $pdo->prepare("UPDATE cash_register SET 
            total_revenue = total_revenue + ?,
            total_service_charge = total_service_charge + ?,
            current_cash_balance = current_cash_balance + ?,
            by_payment_method_json = ?
            WHERE id = 1");
        $uStmt->execute([$totalToPay, $serviceCharge, $cashDelta, $byPmJson]);

        sendResponse(['paid' => true, 'total' => $totalToPay, 'change' => $changeGiven]);
    }
}

sendError('Método não permitido', 405);
